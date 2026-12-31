import {
  runInPaymentTransaction,
  type PaymentPoolLike,
  type PaymentSqlClient,
} from "./mark-order-paid.js"

/**
 * Canonical checkout creation command (blueprint §1.1 / §2.1-§2.3).
 *
 * Single source of truth for persisting an `ops.order_ext` row (plus the
 * applicable pending `ops.subscription` / `ops.credit_pack_balance` rows)
 * regardless of surface (B2C checkout, B2B checkout, promo_100).
 *
 * Invariants applied for EVERY order:
 * - `amount_charged_cents` is always persisted (no more `NULL` amounts).
 * - The normalized `effectiveSku` is recorded (via `price_version_id` +
 *   acquisition `sku`), so annual `b2b_*_monthly` -> `b2b_*_annual`
 *   resolution never desyncs from the charged amount.
 * - SEPA (`bank_transfer`) orders get `payment_state = 'awaiting_bank_transfer'`,
 *   `proforma_status = 'awaiting_payment'` and an ISO 11649 `RF` reference
 *   generated from the monotonic `ops.payment_reference_seq`.
 * - `promo_100` orders settle synchronously (0 €, `paid`) and always leave an
 *   audit row.
 * - Pending `ops.subscription` ('incomplete') / `ops.credit_pack_balance`
 *   (credits_remaining = 0) rows are created when applicable.
 */

export const CREDIT_PACK_TOTAL_BY_SKU: Readonly<Record<string, number>> = {
  pack_5: 5,
  pack_10: 10,
  credit_pack_10: 10,
  credit_pack_25: 25,
  credit_pack_50: 50,
}

/** B2B subscription SKUs (card or SEPA, including 6-month prepaid). */
export const B2B_SUBSCRIPTION_SKUS: ReadonlySet<string> = new Set([
  "b2b_pro_monthly",
  "b2b_pro_annual",
  "b2b_pro_prepaid_6m",
  "b2b_pro_plus_monthly",
  "b2b_pro_plus_annual",
  "b2b_studio_monthly",
  "b2b_studio_annual",
])

export class ActiveSubscriptionExistsError extends Error {
  readonly code = "ACTIVE_SUBSCRIPTION_EXISTS"
  readonly status = 409
  readonly existingSubscriptionId: string | null

  constructor(
    message = "Za ta račun ali podjetje že obstaja aktivna naročnina. Paket spremenite v portalu za obračun.",
    existingSubscriptionId: string | null = null
  ) {
    super(message)
    this.name = "ActiveSubscriptionExistsError"
    this.existingSubscriptionId = existingSubscriptionId
  }
}

export class CreditPackAuthRequiredError extends Error {
  readonly code = "AUTH_REQUIRED"
  readonly status = 401

  constructor(
    message = "Za nakup paketa kreditov se morate najprej prijaviti."
  ) {
    super(message)
    this.name = "CreditPackAuthRequiredError"
  }
}

export type CheckoutPaymentMethod = "card" | "bank_transfer" | "promo_100"

export interface CreateCheckoutOrderInput {
  orderId: string
  /** `b2b` enables company-scoped subscription/credit-pack rows. */
  buyerType: "b2c" | "b2b"
  paymentMethod: CheckoutPaymentMethod
  /** Normalized SKU, e.g. `b2b_pro_plus_annual`. */
  effectiveSku: string
  priceVersionId: string
  amountChargedCents: number
  taxRegime: "non_vat" | "vat"
  isTestMode: boolean
  userId?: string | null
  companyId?: string | null
  billingCompanyId?: string | null
  parentOrderId?: string | null
  parcelEid?: string | null
  acquisition?: Record<string, unknown> | null
  billingSnapshot?: Record<string, unknown> | null
  buyerEmailNormalized?: string | null
  promoCodeId?: string | null
  promoCode?: string | null
  deepOpn?: null | {
    applied?: boolean
    datasetVersion?: string | null
    coveredEids?: string[] | null
  }
  /** For business subscriptions: 'incomplete' (awaiting payment) or 'active' (promo_100). */
  subscriptionStatus?: "incomplete" | "active" | null
  /** For credit packs: total credits of the pack (pending row, 0 until paid). */
  creditsTotal?: number
  /** ZVPot-1 Art. 135 durable consent metadata (Sprint C Phase 2). */
  consentAt?: string | null
  consentIpHmac?: string | null
  consentTextSha256?: string | null
  /** D7 country capture (Stripe BIN / CF IP country). */
  buyerCountryCard?: string | null
  buyerCountryIp?: string | null
  eNaslov?: string | null
}

export interface CreateCheckoutOrderResult {
  orderId: string
  paymentState: "pending" | "awaiting_bank_transfer" | "paid"
  proformaStatus: "not_applicable" | "awaiting_payment" | null
  paymentReferenceRf: string | null
  amountChargedCents: number
}

/**
 * ISO 11649 `RF` check digits for a numeric base (mod-97, letters A=10..Z=35).
 * Algorithm: append `RF00` (digits 27 15 0 0) to the base, interpret as a
 * decimal number, take `98 - (value mod 97)`, zero-padded to two digits.
 */
export function computeIso11649CheckDigits(referenceBase: string): string {
  const digits = referenceBase
    .toUpperCase()
    .replaceAll(/[^0-9A-Z]/g, "")
    .replaceAll(/[A-Z]/g, (ch) => String(ch.codePointAt(0)! - 55))
  const remainder = BigInt(`${digits}271500`) % 97n

  return String(98 - Number(remainder)).padStart(2, "0")
}

/** Formats the RF reference (e.g. `RF182026000023` -> `RF18 2026 0000 23`). */
export function formatRfReferenceDisplay(normalized: string): string {
  const body = normalized.replace(/^RF\d{2}/, "")
  const chunks = [body.slice(0, 4), body.slice(4, 8), body.slice(8)].filter(
    Boolean
  )

  return `RF${normalized.slice(2, 4)} ${chunks.join(" ")}`
}

export interface PaymentReferenceRf {
  /** Stored, de-normalized reference, e.g. `RF182026000023`. */
  normalized: string
  /** Human-readable grouped form, e.g. `RF18 2026 0000 23`. */
  display: string
}

/**
 * Generates the next ISO 11649 `RF` reference from `ops.payment_reference_seq`
 * (year + zero-padded sequence). Collision-free by construction.
 */
export async function nextPaymentReferenceRf(
  tx: PaymentSqlClient
): Promise<PaymentReferenceRf> {
  const res = await tx.query<{ seq: string | number }>(
    `SELECT nextval('ops.payment_reference_seq')::bigint AS seq`
  )
  const seq = Math.max(1, Number(res.rows[0]?.seq ?? 1))
  const now = new Date()
  const year = now.getFullYear()
  const base = `${String(year)}${String(seq).padStart(6, "0")}`
  const check = computeIso11649CheckDigits(base)
  const normalized = `RF${check}${base}`

  return { normalized, display: formatRfReferenceDisplay(normalized) }
}
async function createCheckoutOrderInTx(
  tx: PaymentSqlClient,
  input: CreateCheckoutOrderInput
): Promise<CreateCheckoutOrderResult> {
  const {
    orderId,
    paymentMethod,
    effectiveSku,
    priceVersionId,
    amountChargedCents,
    taxRegime,
    isTestMode,
    userId,
    companyId,
    billingCompanyId,
    parentOrderId,
    parcelEid,
    acquisition,
    billingSnapshot,
    buyerEmailNormalized,
    promoCodeId,
    promoCode,
    deepOpn,
    subscriptionStatus,
    creditsTotal,
    consentAt,
    consentIpHmac,
    consentTextSha256,
    buyerCountryCard,
    buyerCountryIp,
    eNaslov,
  } = input

  const isPromo = paymentMethod === "promo_100"
  const paymentState: "pending" | "awaiting_bank_transfer" | "paid" = isPromo
    ? "paid"
    : paymentMethod === "bank_transfer"
      ? "awaiting_bank_transfer"
      : "pending"

  let paymentReferenceRf: string | null = null
  if (paymentMethod === "bank_transfer") {
    const rf = await nextPaymentReferenceRf(tx)
    paymentReferenceRf = rf.normalized
  }

  const proformaStatus: "not_applicable" | "awaiting_payment" | null =
    paymentMethod === "bank_transfer"
      ? "awaiting_payment"
      : isPromo
        ? "not_applicable"
        : null

  const isBusinessSubscription = B2B_SUBSCRIPTION_SKUS.has(effectiveSku)

  if (isBusinessSubscription && (companyId || userId)) {
    const existingSubRes = companyId
      ? await tx.query<{ id: string }>(
          `SELECT id
           FROM ops.subscription
           WHERE company_id = $1
             AND is_test_mode = $2
             AND status IN ('active', 'trialing', 'past_due')
           LIMIT 1`,
          [companyId, isTestMode]
        )
      : await tx.query<{ id: string }>(
          `SELECT id
           FROM ops.subscription
           WHERE user_id = $1
             AND company_id IS NULL
             AND is_test_mode = $2
             AND status IN ('active', 'trialing', 'past_due')
           LIMIT 1`,
          [userId, isTestMode]
        )
    if (existingSubRes.rows.length > 0) {
      throw new ActiveSubscriptionExistsError(
        undefined,
        existingSubRes.rows[0]?.id ?? null
      )
    }
  }

  const isCreditPack = Object.hasOwn(CREDIT_PACK_TOTAL_BY_SKU, effectiveSku)

  if (isCreditPack && !userId) {
    throw new CreditPackAuthRequiredError()
  }

  // SEPA / card business subscriptions get a pending `ops.subscription`;
  // promo_100 business unlocks keep the legacy behavior (order-level
  // `subscription_status = 'active'`, zero pending row).
  const effectiveSubscriptionStatus =
    subscriptionStatus ??
    (isPromo && isBusinessSubscription
      ? "active"
      : isBusinessSubscription
        ? "incomplete"
        : null)

  const currentDate = new Date()
  const paidAtIso = isPromo ? currentDate.toISOString() : null

  await tx.query(
    `INSERT INTO ops.order_ext (
       order_id, parent_order_id, user_id, parcel_eid, tax_regime,
       payment_method, payment_state, price_version_id, acquisition,
       company_id, billing_company_id, billing_snapshot_json,
       deep_opn_applied, deep_opn_dataset_version, deep_opn_covered_eids,
       is_test_mode, paid_at, proforma_status, promo_code_id, promo_code,
       subscription_status, amount_charged_cents, buyer_email_normalized,
       payment_reference_rf,
       consent_at, consent_ip_hmac, consent_text_sha256,
       buyer_country_card, buyer_country_ip, e_naslov
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11,
               $12::jsonb, $13, $14, $15::text[], $16, $17, $18, $19, $20,
               $21, $22, $23, $24, $25, $26, $27, $28, $29, $30)`,
    [
      orderId,
      parentOrderId ?? null,
      userId ?? null,
      parcelEid ?? null,
      taxRegime,
      paymentMethod,
      paymentState,
      priceVersionId,
      JSON.stringify(acquisition ?? {}),
      companyId ?? null,
      billingCompanyId ?? companyId ?? null,
      JSON.stringify(billingSnapshot ?? {}),
      Boolean(deepOpn?.applied),
      deepOpn?.datasetVersion ?? null,
      deepOpn?.coveredEids ?? null,
      isTestMode,
      paidAtIso,
      proformaStatus,
      promoCodeId ?? null,
      promoCode ?? null,
      effectiveSubscriptionStatus,
      amountChargedCents,
      buyerEmailNormalized?.toLowerCase() ?? null,
      paymentReferenceRf,
      consentAt ?? null,
      consentIpHmac ?? null,
      consentTextSha256 ?? null,
      buyerCountryCard ?? null,
      buyerCountryIp ?? null,
      eNaslov ?? null,
    ]
  )

  if (isBusinessSubscription) {
    const status =
      effectiveSubscriptionStatus === "active" ? "active" : "incomplete"
    if (userId) {
      await tx.query(
        `INSERT INTO ops.subscription (
           user_id, company_id, billing_company_id, sku, status, is_test_mode
         ) VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          userId,
          companyId ?? null,
          billingCompanyId ?? companyId ?? null,
          effectiveSku,
          status,
          isTestMode,
        ]
      )
    }
  } else if (isCreditPack && userId) {
    const total = creditsTotal ?? CREDIT_PACK_TOTAL_BY_SKU[effectiveSku] ?? 0
    if (total > 0) {
      await tx.query(
        `INSERT INTO ops.credit_pack_balance (
           user_id, company_id, price_version_id, sku,
           credits_total, credits_remaining, order_id, is_test_mode
         ) VALUES ($1, $2, $3, $4, $5, 0, $6, $7)
         ON CONFLICT (order_id) DO NOTHING`,
        [
          userId,
          companyId ?? null,
          priceVersionId,
          effectiveSku,
          total,
          orderId,
          isTestMode,
        ]
      )
    }
  }

  return {
    orderId,
    paymentState,
    proformaStatus,
    paymentReferenceRf,
    amountChargedCents,
  }
}

/**
 * Persists a checkout order (plus pending subscription / credit-pack rows) in a
 * single PostgreSQL transaction.
 *
 * Pass an already-open transaction client via `withinTransaction` when the
 * caller coordinates more writes in the same transaction (e.g. B2B checkout
 * which also upserts `ops.user_company` / `ops.company`); otherwise the command
 * opens and commits its own transaction via `runInPaymentTransaction`.
 */
export async function createCheckoutOrder(
  poolOrClient: PaymentPoolLike,
  input: CreateCheckoutOrderInput,
  options?: { withinTransaction?: PaymentSqlClient }
): Promise<CreateCheckoutOrderResult> {
  if (options?.withinTransaction) {
    return createCheckoutOrderInTx(options.withinTransaction, input)
  }

  return runInPaymentTransaction(poolOrClient, (tx) =>
    createCheckoutOrderInTx(tx, input)
  )
}
