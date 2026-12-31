import { randomUUID } from "node:crypto"

import {
  ActiveSubscriptionExistsError,
  ANNUAL_BUSINESS_RATE_CARD,
  B2B_SUBSCRIPTION_SKUS,
  BUSINESS_RATE_CARD,
  CREDIT_PACK_RATE_CARD,
  CREDIT_PACK_TOTAL_BY_SKU,
  createCheckoutOrder,
  enqueueEmailJob,
  NON_VAT_PRICE_LABEL,
  normalizeSiTaxNumber,
  PREPAID_PRO_SEPA_OPTION,
  type MinimalPgQueryClient,
  type PaymentPoolLike,
  type PaymentSqlClient,
} from "@itservant/mod-ops"
import { getAppDb } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { getSessionSSR } from "@/lib/auth"
import { normalizeCompanyName } from "@/lib/company-lookup"
import {
  assertStripeKeyMatchesPaymentMode,
  SandboxKeyMismatchError,
} from "@/lib/payment-mode"
import {
  computePromoDiscountedAmount,
  validatePromoCode,
} from "@/lib/promo-entitlement"
import { BoundedRateLimiter, getTrustedClientIp } from "@/lib/rate-limit"

const b2bCheckoutLimiter = new BoundedRateLimiter(20, 60_000)

const B2bCheckoutSchema = z.object({
  sku: z.string().min(1).max(80),
  billingCycle: z.enum(["monthly", "annual"]).optional().default("monthly"),
  paymentMethod: z.enum(["card", "bank_transfer"]),
  workEmail: z.string().email().max(254),
  companyName: z.string().min(2).max(180),
  taxNumber: z.string().min(6).max(32),
  companyAddress: z.string().max(240).optional().default(""),
  companyPostalCode: z.string().max(20).optional().default(""),
  companyCity: z.string().max(120).optional().default(""),
  companyId: z.string().uuid().optional().nullable(),
  promoCode: z.string().max(64).optional().nullable(),
})

interface DrizzleSessionClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

const B2B_SKUS = [
  ...BUSINESS_RATE_CARD,
  ...ANNUAL_BUSINESS_RATE_CARD,
  ...CREDIT_PACK_RATE_CARD,
  {
    sku: PREPAID_PRO_SEPA_OPTION.sku,
    segment: "business" as const,
    nameSl: PREPAID_PRO_SEPA_OPTION.nameSl,
    amountEur: PREPAID_PRO_SEPA_OPTION.amountEur,
    taxRegime: "non_vat" as const,
    vatRate: null,
    billingPeriod: "one_off" as const,
    featuresSl: [] as string[],
  },
]

export async function POST(req: NextRequest) {
  const clientIp = getTrustedClientIp(req.headers)
  if (!b2bCheckoutLimiter.check(clientIp).allowed) {
    return NextResponse.json(
      { error: "Preveč zahtevkov. Počakajte minuto." },
      { status: 429 }
    )
  }

  let rawBody: unknown
  try {
    rawBody = await req.json()
  } catch {
    return NextResponse.json(
      { error: "Neveljavna oblika JSON zahtevka." },
      { status: 400 }
    )
  }

  const parsed = B2bCheckoutSchema.safeParse(rawBody)
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          "Preverite obvezna polja: naziv podjetja, davčna številka (DŠ) in veljaven službeni e-naslov.",
      },
      { status: 400 }
    )
  }

  const {
    sku,
    billingCycle,
    paymentMethod,
    workEmail,
    companyName,
    taxNumber,
    companyAddress,
    companyPostalCode,
    companyCity,
    companyId,
  } = parsed.data

  const annualSku = sku.replace(/_monthly$/, "_annual")
  const effectiveSku =
    billingCycle === "annual" &&
    annualSku !== sku &&
    B2B_SKUS.some((item) => item.sku === annualSku)
      ? annualSku
      : sku

  const catalogItem = B2B_SKUS.find((item) => item.sku === effectiveSku)
  if (!catalogItem) {
    return NextResponse.json(
      { error: "Izbrani B2B paket ne obstaja." },
      { status: 400 }
    )
  }

  const normTax = normalizeSiTaxNumber(taxNumber.trim(), "SI")
  if (!normTax) {
    return NextResponse.json(
      { error: "Vnesite veljavno 8-mestno slovensko davčno številko." },
      { status: 400 }
    )
  }

  const stripeSecret = process.env.STRIPE_SECRET_KEY?.trim()
  let isTestMode: boolean
  try {
    const modeCheck = assertStripeKeyMatchesPaymentMode(stripeSecret)
    isTestMode = modeCheck.isTestMode
  } catch (err) {
    if (err instanceof SandboxKeyMismatchError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: 500 }
      )
    }
    throw err
  }

  const conn = process.env.DATABASE_URL_APP?.trim()
  if (process.env.NODE_ENV === "production" && !conn) {
    return NextResponse.json(
      {
        error:
          "Baza naročil trenutno ni nastavljena. Pišite nam na podpora@geopodatki.si.",
      },
      { status: 503 }
    )
  }

  const isAnnual =
    billingCycle === "annual" ||
    effectiveSku.endsWith("_annual") ||
    catalogItem.billingPeriod === "annual"
  let amountEur =
    isAnnual &&
    "annualMonthlyEur" in catalogItem &&
    typeof catalogItem.annualMonthlyEur === "number"
      ? catalogItem.annualMonthlyEur * 12
      : catalogItem.amountEur

  const promoCodeRaw = parsed.data.promoCode?.trim() || null
  let appliedPromo: null | {
    code: string
    promoCodeId?: string | null
    discountType?: "free_100" | "percent" | "fixed_eur"
    discountValue?: number
  } = null
  if (promoCodeRaw) {
    const promoCheck = await validatePromoCode(promoCodeRaw, {
      sku: effectiveSku,
      consume: false,
    })
    if (!promoCheck.valid) {
      return NextResponse.json(
        {
          error:
            promoCheck.errorMessage ??
            "Promocijska koda ni veljavna za izbrani paket.",
          code: "INVALID_PROMO_CODE",
        },
        { status: 400 }
      )
    }
    amountEur = computePromoDiscountedAmount(
      amountEur,
      promoCheck.discountType ?? "free_100",
      promoCheck.discountValue ?? 100
    )
    appliedPromo = {
      code: promoCheck.code,
      promoCodeId: promoCheck.promoCodeId ?? null,
      discountType: promoCheck.discountType,
      discountValue: promoCheck.discountValue,
    }
  }
  const isZeroEurPromo = Boolean(appliedPromo && amountEur <= 0)
  const effectivePaymentMethod = isZeroEurPromo ? "promo_100" : paymentMethod

  const isCreditPack = Object.hasOwn(CREDIT_PACK_TOTAL_BY_SKU, effectiveSku)
  const isSubscription =
    !isCreditPack && effectiveSku !== PREPAID_PRO_SEPA_OPTION.sku

  const session = await getSessionSSR(req.headers)
  const cleanEmail = workEmail.trim().toLowerCase()
  let userId = session?.user?.id ?? null
  let resolvedCompanyId: string | null = companyId ?? null
  let existingStripeCustomerId: string | null = null
  const orderId = randomUUID()
  let orderResult:
    | undefined
    | {
        orderId: string
        paymentState: string
        proformaStatus: string | null
        paymentReferenceRf: string | null
        amountChargedCents: number
      }

  if (conn) {
    const db = getAppDb(conn) as unknown as {
      $client?: DrizzleSessionClient & {
        connect?: () => Promise<DrizzleSessionClient & { release: () => void }>
      }
      session?: {
        client?: DrizzleSessionClient & {
          connect?: () => Promise<
            DrizzleSessionClient & { release: () => void }
          >
        }
      }
    }
    const poolOrClient = db.$client ?? db.session?.client
    if (!poolOrClient) {
      return NextResponse.json(
        {
          error:
            "Baza naročil trenutno ni dosegljiva. Poskusite znova ali nam pišite na podpora@geopodatki.si.",
        },
        { status: 503 }
      )
    }

    const leasedClient =
      typeof poolOrClient.connect === "function"
        ? await poolOrClient.connect()
        : null
    const client: DrizzleSessionClient = leasedClient ?? poolOrClient

    let txStarted = false
    try {
      await client.query("BEGIN")
      txStarted = true

      // 1. Resolve or upsert user by email
      if (!userId) {
        const userRes = await client.query(
          `SELECT id FROM "user" WHERE lower(email) = $1 LIMIT 1`,
          [cleanEmail]
        )
        const existingUser = userRes.rows[0] as undefined | { id: string }
        if (existingUser) {
          userId = existingUser.id
        } else {
          const newUserId = randomUUID()
          await client.query(
            `INSERT INTO "user" (id, email, name, "emailVerified", "createdAt", "updatedAt")
             VALUES ($1, $2, $3, false, now(), now())
             ON CONFLICT (email) DO NOTHING`,
            [newUserId, cleanEmail, companyName.trim()]
          )
          const recheck = await client.query(
            `SELECT id FROM "user" WHERE lower(email) = $1 LIMIT 1`,
            [cleanEmail]
          )
          userId =
            (recheck.rows[0] as undefined | { id: string })?.id ?? newUserId
        }
      }

      // 2. Upsert ops.company and link ops.user_company
      if (!resolvedCompanyId) {
        const compRes = await client.query(
          `SELECT id FROM ops.company WHERE country_code = 'SI' AND tax_number = $1 LIMIT 1`,
          [normTax]
        )
        resolvedCompanyId =
          (compRes.rows[0] as undefined | { id: string })?.id ?? null
      }

      if (!resolvedCompanyId) {
        const insComp = await client.query(
          `INSERT INTO ops.company (
             legal_name, normalized_name, country_code, tax_number,
             address, postal_code, city, status, source
           ) VALUES ($1, $2, 'SI', $3, $4, $5, $6, 'pending', 'customer_self')
           ON CONFLICT (country_code, tax_number) WHERE tax_number IS NOT NULL DO NOTHING
           RETURNING id`,
          [
            companyName.trim(),
            normalizeCompanyName(companyName.trim()),
            normTax,
            companyAddress.trim() || null,
            companyPostalCode.trim() || null,
            companyCity.trim() || null,
          ]
        )
        resolvedCompanyId =
          (insComp.rows[0] as undefined | { id: string })?.id ?? null

        if (!resolvedCompanyId) {
          const recheckComp = await client.query(
            `SELECT id FROM ops.company WHERE country_code = 'SI' AND tax_number = $1 LIMIT 1`,
            [normTax]
          )
          resolvedCompanyId =
            (recheckComp.rows[0] as undefined | { id: string })?.id ?? null
        }
      }

      if (userId && resolvedCompanyId) {
        await client.query(
          `UPDATE ops.user_company
           SET is_default = false
           WHERE user_id = $1 AND is_default = true AND company_id <> $2`,
          [userId, resolvedCompanyId]
        )
        await client.query(
          `INSERT INTO ops.user_company (user_id, company_id, is_default)
           VALUES ($1, $2, true)
           ON CONFLICT (user_id, company_id) DO UPDATE SET is_default = true`,
          [userId, resolvedCompanyId]
        )
      }

      // 2b. Duplicate subscription guard (same payment mode)
      if (B2B_SUBSCRIPTION_SKUS.has(effectiveSku)) {
        const activeSubRes = resolvedCompanyId
          ? await client.query(
              `SELECT id
               FROM ops.subscription
               WHERE company_id = $1
                 AND is_test_mode = $2
                 AND status IN ('active', 'trialing', 'past_due')
               LIMIT 1`,
              [resolvedCompanyId, isTestMode]
            )
          : userId
            ? await client.query(
                `SELECT id
                 FROM ops.subscription
                 WHERE user_id = $1
                   AND company_id IS NULL
                   AND is_test_mode = $2
                   AND status IN ('active', 'trialing', 'past_due')
                 LIMIT 1`,
                [userId, isTestMode]
              )
            : { rows: [] }
        if (activeSubRes.rows.length > 0) {
          await client.query("ROLLBACK")
          txStarted = false

          return NextResponse.json(
            {
              error:
                "Za ta račun ali podjetje že obstaja aktivna naročnina. Paket lahko spremenite v portalu za obračun.",
              code: "ACTIVE_SUBSCRIPTION_EXISTS",
              portalHint: "/api/account/billing-portal",
            },
            { status: 409 }
          )
        }
      }

      // 2c. Reuse existing Stripe Customer ID when present
      if (userId || resolvedCompanyId) {
        const custRes = await client.query(
          `SELECT stripe_customer_id
           FROM ops.order_ext
           WHERE stripe_customer_id IS NOT NULL
             AND COALESCE(is_test_mode, false) = $3
             AND (
               ($1::text IS NOT NULL AND (user_id = $1 OR claimed_user_id = $1))
               OR ($2::uuid IS NOT NULL AND company_id = $2)
             )
           ORDER BY created_at DESC
           LIMIT 1`,
          [userId, resolvedCompanyId, isTestMode]
        )
        existingStripeCustomerId =
          (
            custRes.rows[0] as
              | undefined
              | { stripe_customer_id?: string | null }
          )?.stripe_customer_id ?? null
      }

      // 3. Resolve pricing.price_version
      const pvRes = await client.query(
        `SELECT pv.id
         FROM pricing.price_version pv
         JOIN pricing.product p ON p.sku = pv.sku
         WHERE pv.sku = $1 AND p.active = true
         ORDER BY pv.effective_from DESC
         LIMIT 1`,
        [effectiveSku]
      )
      const priceVersionId =
        (pvRes.rows[0] as undefined | { id: string })?.id ?? null
      if (!priceVersionId) {
        throw new Error(`Missing active price_version for SKU ${effectiveSku}`)
      }

      // 4. Unified order persistence (blueprint §1.1) — the shared command
      // persists ops.order_ext plus pending ops.subscription /
      // ops.credit_pack_balance rows, always storing amount_charged_cents, the
      // normalized effectiveSku, proforma_status='awaiting_payment' and the
      // ISO 11649 RF reference for SEPA.
      const billingSnapshot = {
        billingMode: "company",
        companyId: resolvedCompanyId,
        legalName: companyName.trim(),
        taxNumber: normTax,
        address: companyAddress.trim() || null,
        postalCode: companyPostalCode.trim() || null,
        city: companyCity.trim() || null,
        buyerEmail: cleanEmail,
      }

      const chargedCents = Math.round(amountEur * 100)
      const result = await createCheckoutOrder(
        client as unknown as PaymentPoolLike,
        {
          orderId,
          buyerType: "b2b",
          paymentMethod: effectivePaymentMethod,
          effectiveSku,
          priceVersionId,
          amountChargedCents: chargedCents,
          taxRegime: "non_vat",
          isTestMode,
          userId,
          companyId: resolvedCompanyId,
          billingCompanyId: resolvedCompanyId,
          acquisition: {
            channel: "b2b_checkout_first",
            buyerEmail: cleanEmail,
            ...(appliedPromo && { promoCode: appliedPromo.code }),
          },
          billingSnapshot,
          buyerEmailNormalized: cleanEmail,
          promoCodeId: appliedPromo?.promoCodeId ?? null,
          promoCode: appliedPromo?.code ?? null,
          creditsTotal: isCreditPack
            ? (CREDIT_PACK_TOTAL_BY_SKU[effectiveSku] ?? undefined)
            : undefined,
        },
        { withinTransaction: client as unknown as PaymentSqlClient }
      )
      orderResult = result

      if (isZeroEurPromo && promoCodeRaw) {
        const consumed = await validatePromoCode(promoCodeRaw, {
          sku: effectiveSku,
          consume: true,
          client: client as unknown as MinimalPgQueryClient,
        })
        if (!consumed.valid) {
          throw new Error("PROMO_CONSUME_FAILED")
        }
      }

      await client.query("COMMIT")
      txStarted = false
    } catch (err) {
      if (txStarted) {
        try {
          await client.query("ROLLBACK")
        } catch {
          // Ignore rollback failure
        }
      }
      if (err instanceof Error && err.message === "PROMO_CONSUME_FAILED") {
        return NextResponse.json(
          {
            error: "Promocijska koda je že porabljena ali je potekla.",
            code: "INVALID_PROMO_CODE",
          },
          { status: 400 }
        )
      }
      if (err instanceof ActiveSubscriptionExistsError) {
        return NextResponse.json(
          {
            error: err.message,
            code: err.code,
            portalHint: "/api/account/billing-portal",
          },
          { status: 409 }
        )
      }
      const pgErr = err as {
        code?: string
        constraint?: string
        detail?: string
        message?: string
      }
      console.error("[checkout/b2b] DB error:", {
        message: pgErr.message ?? "unknown",
        code: pgErr.code ?? null,
        constraint: pgErr.constraint ?? null,
        detail: pgErr.detail ?? null,
      })

      return NextResponse.json(
        {
          error:
            "Baza naročil trenutno ni dosegljiva. Poskusite znova ali nam pišite na podpora@geopodatki.si.",
        },
        { status: 503 }
      )
    } finally {
      leasedClient?.release()
    }
  }

  // Zero-EUR (free_100 / 100% discount): bypass Stripe & Minimax accounting_outbox.
  if (isZeroEurPromo && appliedPromo) {
    if (conn) {
      try {
        const pgClient = (
          getAppDb(conn) as unknown as { $client?: MinimalPgQueryClient }
        ).$client
        await pgClient?.query(
          `INSERT INTO core.job_queue (queue, dedupe_key, payload, run_at, max_attempts)
           VALUES ('email.order_paid', $1, $2::jsonb, now(), 5)
           ON CONFLICT (queue, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`,
          [
            `email.order_paid:${orderId}`,
            JSON.stringify({
              orderId,
              buyerEmail: cleanEmail,
              amountCents: 0,
            }),
          ]
        )
      } catch (err) {
        console.warn(
          "[checkout/b2b] promo_100 email.order_paid enqueue failed",
          {
            orderId,
            error: err instanceof Error ? err.message : String(err),
          }
        )
      }
    }

    return NextResponse.json({
      orderId,
      sku: effectiveSku,
      paymentMethod: "promo_100",
      paymentState: "paid",
      amountEur: 0,
      promoCode: appliedPromo.code,
      unlocked: true,
      taxClause: NON_VAT_PRICE_LABEL,
      message:
        "Promocijska koda sprejeta: 100 % popust (0,00 €). Dostop je aktiviran.",
    })
  }

  // SEPA proforma flow
  // NOTE: no auto-login and no standalone magic-link email on checkout submit
  // (blueprint §2.1) — the inbox-proof magic link is an explicit user action.
  if (paymentMethod === "bank_transfer") {
    const reference =
      orderResult?.paymentReferenceRf ??
      `SI00 ${orderId.slice(0, 8).toUpperCase()}`
    const due = new Date(Date.now() + 15 * 24 * 60 * 60 * 1000)
    const dueDateSl = `${String(due.getDate())}. ${String(due.getMonth() + 1)}. ${String(due.getFullYear())}`
    const iban =
      process.env.SEPA_RECIPIENT_IBAN?.trim() || "LT00 3250 0000 0000 0000"
    const bic = process.env.SEPA_RECIPIENT_BIC?.trim() || "REVOLT21"
    const recipientName =
      process.env.SEPA_RECIPIENT_NAME?.trim() || "geopodatki.si"
    const epcQrPayload = [
      "BCD",
      "002",
      "1",
      "SCT",
      bic,
      recipientName,
      iban.replaceAll(/\s+/g, ""),
      `EUR${amountEur.toFixed(2)}`,
      "",
      reference,
      `Plačilo ${catalogItem.nameSl}`,
    ].join("\n")

    const appUrl = process.env.APP_PUBLIC_URL?.trim() || "https://geopodatki.si"
    if (conn) {
      const pgClient = (
        getAppDb(conn) as unknown as { $client?: MinimalPgQueryClient }
      ).$client
      const enqueued = await enqueueEmailJob(
        pgClient,
        {
          to: cleanEmail,
          templatePayload: {
            template: "order_sepa_instructions",
            orderId,
            amountEurCents: Math.round(amountEur * 100),
            iban,
            bic,
            recipientName,
            referenceSi00: reference,
            dueDateSl,
            epcQrPayload,
            accountUrl: `${appUrl}/racun`,
            buyerName: companyName.trim(),
            buyerAddress: parsed.data.companyAddress.trim() || null,
            buyerPostalCode: parsed.data.companyPostalCode.trim() || null,
            buyerCity: parsed.data.companyCity.trim() || null,
            buyerTaxNumber: normalizeSiTaxNumber(taxNumber),
            sku,
            billingCycle: parsed.data.billingCycle ?? null,
          },
        },
        `b2b-sepa:${orderId}`
      )
      if (!enqueued) {
        console.warn("[checkout/b2b] SEPA instructions email not enqueued", {
          orderId,
          hasPgClient: Boolean(pgClient),
        })
      }
    }

    return NextResponse.json({
      orderId,
      sku: effectiveSku,
      paymentReferenceRf: orderResult?.paymentReferenceRf ?? null,
      paymentMethod: "bank_transfer",
      paymentState: "awaiting_bank_transfer",
      amountEur,
      taxClause: NON_VAT_PRICE_LABEL,
      sepa: {
        reference,
        iban,
        bic,
        recipientName,
        dueDateSl,
        purpose: `Plačilo ${catalogItem.nameSl}`,
      },
    })
  }

  // Stripe card checkout flow
  if (!stripeSecret) {
    return NextResponse.json({
      orderId,
      sku: effectiveSku,
      paymentMethod: "card",
      paymentState: "pending",
      amountEur,
      taxClause: NON_VAT_PRICE_LABEL,
      demoMode: true,
      message:
        "Testni način (Stripe ključ ni aktiven): B2B naročilo je zabeleženo.",
    })
  }

  const appUrl = process.env.APP_PUBLIC_URL?.trim() || "https://geopodatki.si"
  const params = new URLSearchParams({
    mode: isSubscription ? "subscription" : "payment",
    locale: "sl",
    client_reference_id: orderId,
    success_url:
      appUrl +
      "/api/checkout/return?order=" +
      encodeURIComponent(orderId) +
      "&session_id={CHECKOUT_SESSION_ID}&checkout=success&return_path=" +
      encodeURIComponent("/racun"),
    cancel_url: `${appUrl}/narocilo/b2b?plan=${encodeURIComponent(sku)}`,
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "eur",
    "line_items[0][price_data][unit_amount]": String(
      Math.round(amountEur * 100)
    ),
    "line_items[0][price_data][product_data][name]": catalogItem.nameSl,
    ...(existingStripeCustomerId
      ? { customer: existingStripeCustomerId }
      : { customer_email: cleanEmail }),
    "metadata[order_id]": orderId,
    "metadata[sku]": effectiveSku,
    "metadata[company_id]": resolvedCompanyId ?? "",
  })
  if (isSubscription) {
    params.set(
      "line_items[0][price_data][recurring][interval]",
      isAnnual ? "year" : "month"
    )
    params.set("subscription_data[metadata][order_id]", orderId)
  } else {
    params.set("payment_intent_data[metadata][order_id]", orderId)
  }

  try {
    const stripeRes = await fetch(
      "https://api.stripe.com/v1/checkout/sessions",
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${stripeSecret}`,
          "content-type": "application/x-www-form-urlencoded",
          "Idempotency-Key": `checkout:${orderId}`,
        },
        body: params.toString(),
        signal: AbortSignal.timeout(8000),
      }
    )
    if (!stripeRes.ok) {
      return NextResponse.json(
        {
          error:
            "Plačilni sistem Stripe trenutno ni odziven. Uporabite SEPA predračun ali poskusite znova.",
        },
        { status: 502 }
      )
    }
    const stripeSession = (await stripeRes.json()) as {
      id?: string
      url?: string
    }
    if (conn && stripeSession.id) {
      try {
        const db = getAppDb(conn) as unknown as {
          $client?: DrizzleSessionClient
          session?: { client?: DrizzleSessionClient }
        }
        const client = db.$client ?? db.session?.client
        await client?.query(
          `UPDATE ops.order_ext
           SET stripe_session_id = COALESCE($2, stripe_session_id)
           WHERE order_id = $1`,
          [orderId, stripeSession.id]
        )
      } catch {
        // Best-effort session ID backfill
      }
    }
    if (stripeSession.url) {
      return NextResponse.json({
        orderId,
        sku: effectiveSku,
        paymentMethod: "card",
        paymentState: "pending",
        amountEur,
        taxClause: NON_VAT_PRICE_LABEL,
        checkoutUrl: stripeSession.url,
      })
    }
  } catch {
    return NextResponse.json(
      {
        error:
          "Povezava s plačilnim sistemom Stripe ni uspela. Uporabite SEPA predračun.",
      },
      { status: 502 }
    )
  }

  return NextResponse.json(
    { error: "Stripe seja ni vrnila naslova za plačilo." },
    { status: 502 }
  )
}
