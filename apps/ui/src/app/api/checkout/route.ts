import { createHash, createHmac, randomUUID } from "node:crypto"

import {
  assertSkuAllowedForArchetype,
  ForbiddenArchetype,
  getDeepOpnEligibility,
  SKU_ARCHETYPE_MATRIX,
  type CanonicalSku,
} from "@itservant/mod-cadastre"
import {
  ANNUAL_BUSINESS_RATE_CARD,
  B2B_SUBSCRIPTION_SKUS,
  BUSINESS_RATE_CARD,
  CONSUMER_RATE_CARD,
  CREDIT_PACK_RATE_CARD,
  CREDIT_PACK_TOTAL_BY_SKU,
  CreditPackAuthRequiredError,
  createCheckoutOrder,
  enqueueEmailJob,
  NON_VAT_PRICE_LABEL,
  normalizeSiTaxNumber,
  PREPAID_PRO_SEPA_OPTION,
  SUBSCRIBER_TOPUP_OPTIONS,
  type CheckoutPaymentMethod,
  type MinimalPgQueryClient,
  type PaymentPoolLike,
} from "@itservant/mod-ops"
import { getAppDb } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { getSessionSSR } from "@/lib/auth"
import { normalizeCompanyName } from "@/lib/company-lookup"
import { getGeoPool } from "@/lib/geo-db"
import { lookupParcelByKoSt } from "@/lib/gurs-wfs"
import { verifyOrderAccessToken } from "@/lib/order-access-token"
import {
  assertStripeKeyMatchesPaymentMode,
  SandboxKeyMismatchError,
} from "@/lib/payment-mode"
import {
  BETA_ENTITLEMENT_COOKIE,
  computePromoDiscountedAmount,
  createEntitlementCookieValue,
  validatePromoCode,
  type PromoValidationResult,
} from "@/lib/promo-entitlement"
import { BoundedRateLimiter, getTrustedClientIp } from "@/lib/rate-limit"

const checkoutRateLimiter = new BoundedRateLimiter(20, 60_000)
const SINGLE_PARCEL_SKUS = new Set([
  "pdf_report",
  "pdf_report_investor",
  "dxf_only",
  "bundle_pdf_dxf",
  "bundle_deep_opn",
  "topup_pro_single",
  "topup_pro_plus_single",
  "topup_studio_single",
])

const TOPUP_BY_SKU = SUBSCRIBER_TOPUP_OPTIONS as Record<
  string,
  {
    sku: string
    requiredTier: string
    allowedParentSkus: readonly string[]
    nameSl: string
    amountEur: number
  }
>

const CheckoutRequestSchema = z.object({
  sku: z.string().min(1),
  paymentMethod: z.enum(["card", "bank_transfer"]),
  billingCycle: z.enum(["monthly", "annual"]).optional(),
  billingMode: z.enum(["personal", "company"]).optional(),
  buyerEmail: z.string().email().max(254).optional(),
  companyName: z.string().max(180).optional(),
  taxNumber: z.string().max(32).optional(),
  companyAddress: z.string().max(240).optional(),
  companyPostalCode: z.string().max(20).optional(),
  companyCity: z.string().max(120).optional(),
  companyId: z.string().uuid().optional().nullable(),
  saveCompanyToBook: z.boolean().optional(),
  zvpot1WaiverAccepted: z.boolean().optional(),
  upgradeFromOrderId: z.string().uuid().optional().nullable(),
  orderToken: z.string().max(512).optional().nullable(),
  buyerCountry: z.string().max(4).optional().nullable(),
  eNaslov: z.string().max(254).optional().nullable(),
  parcelEid: z.string().max(64).optional().nullable(),
  parcelEids: z.array(z.string().max(64)).max(50).optional(),
  koId: z.number().int().positive().optional().nullable(),
  parcelNumber: z.string().max(64).optional().nullable(),
  parcelNumbers: z.array(z.string().max(64)).max(50).optional(),
  archetype: z
    .enum(["PARCELA", "HISA", "STANOVANJE", "KMETIJSKO", "POSLOVNO"])
    .optional()
    .nullable(),
  municipality: z.string().max(160).optional().nullable(),
  promoCode: z.string().max(64).optional().nullable(),
  returnPath: z.string().max(500).optional().nullable(),
  acquisition: z
    .object({
      utmSource: z.string().max(120).optional(),
      utmMedium: z.string().max(120).optional(),
      utmCampaign: z.string().max(120).optional(),
      referrer: z.string().max(300).optional(),
    })
    .default({}),
})

interface DrizzleSessionClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

const PAID_SKUS = [
  ...CONSUMER_RATE_CARD.filter((item) => item.amountEur > 0),
  ...CREDIT_PACK_RATE_CARD,
  ...BUSINESS_RATE_CARD,
  ...ANNUAL_BUSINESS_RATE_CARD,
  ...Object.values(SUBSCRIBER_TOPUP_OPTIONS).map((t) => ({
    sku: t.sku,
    segment: "business" as const,
    nameSl: t.nameSl,
    amountEur: t.amountEur,
    taxRegime: "non_vat" as const,
    vatRate: null,
    billingPeriod: "one_off" as const,
    featuresSl: [],
  })),
  {
    sku: PREPAID_PRO_SEPA_OPTION.sku,
    segment: "business" as const,
    nameSl: PREPAID_PRO_SEPA_OPTION.nameSl,
    amountEur: PREPAID_PRO_SEPA_OPTION.amountEur,
    taxRegime: "non_vat" as const,
    vatRate: null,
    billingPeriod: "one_off" as const,
    featuresSl: [],
  },
]

export async function POST(req: NextRequest) {
  const clientIp = getTrustedClientIp(req.headers)
  if (!checkoutRateLimiter.check(clientIp).allowed) {
    return NextResponse.json(
      { error: "Preveč zahtevkov za naročilo. Počakajte minuto." },
      { status: 429 }
    )
  }

  let rawBody: unknown
  try {
    rawBody = await req.json()
  } catch {
    return NextResponse.json(
      { error: "Neveljavna oblika JSON zahtevka.", code: "VALIDATION_ERROR" },
      { status: 400 }
    )
  }

  const parsed = CheckoutRequestSchema.safeParse(rawBody)
  if (!parsed.success) {
    console.warn("[checkout] validation failed", parsed.error.flatten())

    return NextResponse.json(
      { error: "Neveljavni podatki za naročilo.", code: "VALIDATION_ERROR" },
      { status: 400 }
    )
  }

  const {
    sku,
    paymentMethod,
    billingCycle,
    billingMode,
    buyerEmail,
    companyName,
    taxNumber,
    companyAddress,
    companyPostalCode,
    companyCity,
    companyId,
    saveCompanyToBook,
    zvpot1WaiverAccepted,
    upgradeFromOrderId,
    orderToken,
    buyerCountry,
    eNaslov,
    parcelEid,
    parcelEids,
    koId: bodyKoId,
    parcelNumber: bodyParcelNumber,
    parcelNumbers: bodyParcelNumbers,
    archetype,
    promoCode,
    returnPath,
    acquisition,
  } = parsed.data

  const effectiveBillingModeEarly =
    billingMode === "company" ||
    Boolean(companyName?.trim() || taxNumber?.trim())
      ? "company"
      : "personal"

  // D7: Block non-SI B2B server-side in v1
  if (effectiveBillingModeEarly === "company") {
    const normalizedCountry = buyerCountry?.trim().toUpperCase() || null
    const rawTaxPrefix = taxNumber
      ?.trim()
      .toUpperCase()
      .match(/^([A-Z]{2})/)?.[1]
    if (
      (normalizedCountry && normalizedCountry !== "SI") ||
      (rawTaxPrefix && rawTaxPrefix !== "SI")
    ) {
      return NextResponse.json(
        {
          error:
            "V trenutni različici so poslovna naročila (B2B) na voljo izključno za slovenska podjetja (SI).",
          code: "VALIDATION_ERROR",
        },
        { status: 400 }
      )
    }
  }

  let sessionUserId: string | null
  try {
    const session = await getSessionSSR(req.headers)
    sessionUserId = session?.user?.id ?? null
  } catch {
    sessionUserId = null
  }
  const catalogItem = PAID_SKUS.find((item) => item.sku === sku)
  if (!catalogItem) {
    return NextResponse.json(
      { error: "Neznan plačljivi artikel." },
      { status: 404 }
    )
  }

  // ZVPot-1 Art. 135: mandatory explicit consent checkbox for B2C digital content
  if (
    effectiveBillingModeEarly === "personal" &&
    catalogItem.segment !== "business" &&
    zvpot1WaiverAccepted !== true
  ) {
    return NextResponse.json(
      {
        error:
          "Za nadaljevanje potrdite soglasje za takojšnjo dobavo digitalne vsebine in izgubo pravice do odstopa od pogodbe (135. člen ZVPot-1).",
        code: "CONSENT_REQUIRED",
      },
      { status: 400 }
    )
  }

  try {
    assertSkuAllowedForArchetype(sku, archetype ?? null)
  } catch (err) {
    if (err instanceof ForbiddenArchetype) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: 403 }
      )
    }
    throw err
  }

  if (SINGLE_PARCEL_SKUS.has(sku) && !parcelEid?.trim()) {
    return NextResponse.json(
      {
        error: "Za posamezno parcelo je obvezen identifikator parcelEid.",
        code: "VALIDATION_ERROR",
      },
      { status: 400 }
    )
  }

  // Safeguard A: Server-side multi-parcel cap.
  // Keep .max(50) in schema: <= 5 deduplicated parcels allowed (manual join).
  // > 5 parcels allowed ONLY when every submitted parcel belongs to the
  // authoritative default-linked building (stavbišče) set for (koId, parcelNumber),
  // resolved with the EXACT same lookupParcelByKoSt resolver and normalization
  // used by /analiza and the Map drawer.
  const normalizeParcelNum = (raw: string): string => {
    const trimmed = raw.trim()
    if (!trimmed) return ""

    return trimmed.includes("/") ? trimmed : trimmed.replaceAll("-", "/")
  }
  const dedupedSubmittedParcels = Array.from(
    new Set(
      [
        ...(bodyParcelNumbers ?? []),
        ...(bodyParcelNumber?.trim() ? [bodyParcelNumber.trim()] : []),
      ]
        .map(normalizeParcelNum)
        .filter(Boolean)
    )
  )
  const dedupedSubmittedEids = Array.from(
    new Set(
      [...(parcelEids ?? []), ...(parcelEid?.trim() ? [parcelEid.trim()] : [])]
        .map((e) => e.trim())
        .filter(Boolean)
    )
  )
  const submittedParcelCount = Math.max(
    dedupedSubmittedParcels.length,
    dedupedSubmittedEids.length
  )
  if (submittedParcelCount > 5) {
    const manualCapError = () =>
      NextResponse.json(
        {
          error:
            "Ročno lahko združite največ 5 parcel; več parcel je dovoljenih le za samodejno povezan gradbeni sklop.",
          code: "MANUAL_PARCEL_LIMIT_EXCEEDED",
        },
        { status: 400 }
      )
    const normalizedPrimary = bodyParcelNumber?.trim()
      ? normalizeParcelNum(bodyParcelNumber)
      : ""
    if (!bodyKoId || !normalizedPrimary) {
      return manualCapError()
    }
    try {
      const authoritativeLookup = await lookupParcelByKoSt(
        bodyKoId,
        normalizedPrimary
      )
      if (!authoritativeLookup) {
        return manualCapError()
      }
      const allowedEids = new Set<string>(
        [
          authoritativeLookup.parcel.eid,
          ...authoritativeLookup.linkedParcels.map((lp) => lp.eid),
        ]
          .map((e) => e.trim())
          .filter(Boolean)
      )
      const allowedNums = new Set<string>(
        [
          authoritativeLookup.parcel.parcelNumber,
          ...authoritativeLookup.linkedParcels.map((lp) => lp.parcelNumber),
        ]
          .map(normalizeParcelNum)
          .filter(Boolean)
      )
      const numsValid = dedupedSubmittedParcels.every((pn) =>
        allowedNums.has(pn)
      )
      const eidsValid = dedupedSubmittedEids.every((e) => allowedEids.has(e))
      if (allowedNums.size === 0 || !numsValid || !eidsValid) {
        return manualCapError()
      }
    } catch {
      return manualCapError()
    }
  }

  const topupRule = TOPUP_BY_SKU[sku]
  if (topupRule) {
    if (!sessionUserId) {
      return NextResponse.json(
        {
          error:
            "Dokup paketa po znižani ceni je na voljo izključno prijavljenim naročnikom poslovnih paketov.",
          code: "FORBIDDEN_TOPUP",
        },
        { status: 403 }
      )
    }
    const appConn = process.env.DATABASE_URL_APP?.trim()
    if (!appConn) {
      return NextResponse.json(
        {
          error: "Baza naročil trenutno ni na voljo.",
          code: "DB_UNAVAILABLE",
        },
        { status: 503 }
      )
    }
    try {
      const db = getAppDb(appConn) as unknown as {
        $client?: DrizzleSessionClient
        session?: { client?: DrizzleSessionClient }
      }
      const client = db.$client ?? db.session?.client
      const subRes = client
        ? await client.query(
            `SELECT o.order_id
             FROM ops.order_ext o
             JOIN pricing.price_version pv ON pv.id = o.price_version_id
             WHERE o.user_id = $1
               AND o.payment_state = 'paid'
               AND pv.sku = ANY($2)
               AND o.created_at >= now() - interval '366 days'
             LIMIT 1`,
            [sessionUserId, [...topupRule.allowedParentSkus]]
          )
        : { rows: [] }
      if (subRes.rows.length === 0) {
        return NextResponse.json(
          {
            error:
              "Za ta dokup potrebujete aktivno ustrezno poslovno naročnino.",
            code: "FORBIDDEN_TOPUP",
          },
          { status: 403 }
        )
      }
    } catch {
      return NextResponse.json(
        {
          error: "Preverjanje aktivne naročnine ni uspelo.",
          code: "FORBIDDEN_TOPUP",
        },
        { status: 403 }
      )
    }
  }

  let deepOpnApplied = false
  let deepOpnDatasetVersion: string | null = null
  let deepOpnCoveredEids: string[] | null = null
  if (sku === "bundle_deep_opn") {
    const geoPool = getGeoPool()
    if (!geoPool) {
      return NextResponse.json(
        {
          error:
            "Preverjanje pokritosti globinskega OPN trenutno ni dosegljivo. Poskusite znova ali izberite standardni paket (19,90 €).",
          code: "DEEP_OPN_UNAVAILABLE",
        },
        { status: 503 }
      )
    }

    const allParcelEids = Array.from(
      new Set(
        [
          ...(parcelEid?.trim() ? [parcelEid.trim()] : []),
          ...(parcelEids ?? []).map((e) => e.trim()).filter(Boolean),
        ].filter(Boolean)
      )
    )
    const allParcelNumbers = Array.from(
      new Set(
        [
          ...(bodyParcelNumber?.trim() ? [bodyParcelNumber.trim()] : []),
          ...(bodyParcelNumbers ?? []).map((n) => n.trim()).filter(Boolean),
        ].filter(Boolean)
      )
    )

    let resolvedEids = [...allParcelEids]
    if (resolvedEids.length === 0 && bodyKoId && allParcelNumbers.length > 0) {
      try {
        const parcelRes = await geoPool.query<{ eid: string }>(
          `SELECT eid
           FROM cadastre.parcels
           WHERE ko_id = $1 AND parcel_number = ANY($2::text[])`,
          [bodyKoId, allParcelNumbers]
        )
        resolvedEids = parcelRes.rows.map((r) => r.eid)
      } catch {
        return NextResponse.json(
          {
            error:
              "Preverjanje pokritosti globinskega OPN trenutno ni dosegljivo. Poskusite znova.",
            code: "DEEP_OPN_UNAVAILABLE",
          },
          { status: 503 }
        )
      }
    }

    if (resolvedEids.length === 0) {
      return NextResponse.json(
        {
          error:
            "Globinski OPN za izbrano parcelo oziroma njeno EUP ni na voljo; izberite standardni paket (19,90 €).",
          code: "DEEP_OPN_UNAVAILABLE",
        },
        { status: 400 }
      )
    }

    const eligibility = await getDeepOpnEligibility(geoPool, resolvedEids)
    if (eligibility.status === "unknown") {
      return NextResponse.json(
        {
          error:
            "Preverjanje pokritosti globinskega OPN trenutno ni dosegljivo. Poskusite znova.",
          code: "DEEP_OPN_UNAVAILABLE",
        },
        { status: 503 }
      )
    }
    if (eligibility.status === "ineligible") {
      return NextResponse.json(
        {
          error:
            "Globinski OPN za izbrano parcelo oziroma njeno EUP ni na voljo; izberite standardni paket (19,90 €).",
          code: "DEEP_OPN_UNAVAILABLE",
        },
        { status: 400 }
      )
    }

    deepOpnApplied = true
    deepOpnDatasetVersion = eligibility.datasetVersion
    deepOpnCoveredEids = eligibility.coveredParcelEids
  }

  // SEPA bank transfer strictly requires buyerEmail for proforma & payment instructions.
  // Card/wallet checkout allows optional buyerEmail (Stripe supplies customer_details.email
  // in webhook/reconcile before markOrderPaid, confirmation email, and accounting_outbox).
  if (paymentMethod === "bank_transfer" && !buyerEmail?.trim()) {
    return NextResponse.json(
      {
        error:
          "Za SEPA nakazilo vnesite veljaven e-poštni naslov kupca za pošiljanje predračuna.",
        code: "VALIDATION_ERROR",
      },
      { status: 400 }
    )
  }

  const isProd = process.env.NODE_ENV === "production"
  const conn = process.env.DATABASE_URL_APP?.trim()
  if (isProd && !conn) {
    return NextResponse.json(
      {
        error:
          "Baza naročil trenutno ni nastavljena. Pišite nam na podpora@geopodatki.si.",
        code: "DB_UNAVAILABLE",
      },
      { status: 503 }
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
        {
          error: err.message,
          code: err.code,
        },
        { status: 500 }
      )
    }
    throw err
  }
  const orderId = randomUUID()
  let sepaReferenceRf: string | null = null
  let priceVersionId: string | null = null
  // D4: annual subscriptions must resolve the `_annual` price version
  // (e.g. b2b_pro_plus_monthly -> b2b_pro_plus_annual), not a bogus
  // `b2b_pro_plus_monthly_annual` SKU with a monthly price_version + annual amount.
  const annualSku =
    billingCycle === "annual" && sku.endsWith("_monthly")
      ? sku.replace(/_monthly$/, "_annual")
      : sku
  const isAnnual =
    (annualSku !== sku || billingCycle === "annual") &&
    "annualMonthlyEur" in catalogItem &&
    typeof catalogItem.annualMonthlyEur === "number"
  let amountEur = isAnnual
    ? (catalogItem.annualMonthlyEur as number) * 12
    : catalogItem.amountEur
  let taxRegime: "non_vat" | "vat" = "non_vat"
  let parentOrderId: string | null = null
  let resolvedCompanyId: string | null = companyId ?? null
  let existingStripeCustomerId: string | null = null
  let appliedPromo: PromoValidationResult | null = null
  const effectiveBillingMode: "personal" | "company" =
    billingMode ??
    (resolvedCompanyId || (companyName?.trim() && taxNumber?.trim())
      ? "company"
      : "personal")

  const normalizedPrimaryParcel = bodyParcelNumber?.trim()
    ? normalizeParcelNum(bodyParcelNumber.split("+", 1)[0] ?? "")
    : ""
  const normalizedAllParcels = Array.from(
    new Set(
      [
        ...dedupedSubmittedParcels.flatMap((p) => p.split(/[+,]/)),
        ...(normalizedPrimaryParcel ? [normalizedPrimaryParcel] : []),
      ]
        .map(normalizeParcelNum)
        .filter(Boolean)
    )
  )
  const parcelFields =
    normalizedAllParcels.length > 1
      ? {
          parcels: normalizedAllParcels.join(","),
          parcelNumbers: normalizedAllParcels,
        }
      : undefined
  const enrichedAcquisition = {
    ...acquisition,
    koId: bodyKoId ?? null,
    parcelNumber: normalizedPrimaryParcel || null,
    ...parcelFields,
    parcelEid: parcelEid?.trim() || null,
    buyerEmail: buyerEmail ?? null,
    billingMode: effectiveBillingMode,
    companyName: companyName ?? null,
    taxNumber: taxNumber ?? null,
    billingCycle: billingCycle ?? "monthly",
    zvpot1WaiverAccepted: Boolean(zvpot1WaiverAccepted),
  }

  if (conn) {
    try {
      const db = getAppDb(conn) as unknown as {
        $client?: DrizzleSessionClient
        session?: { client?: DrizzleSessionClient }
      }
      const client = db.$client ?? db.session?.client
      if (!client) {
        return NextResponse.json(
          {
            error:
              "Povezava z bazo naročil trenutno ni na voljo. Pišite nam na podpora@geopodatki.si.",
            code: "DB_UNAVAILABLE",
          },
          { status: 503 }
        )
      }

      const priceLookupSku =
        SKU_ARCHETYPE_MATRIX[annualSku as CanonicalSku]?.priceLookupSku ??
        annualSku
      const lookupSkus = Array.from(new Set([annualSku, priceLookupSku]))
      const pvRes = await client.query(
        `SELECT id, amount::float8 AS amount_eur, tax_regime
         FROM pricing.price_version
         WHERE sku = ANY($1) AND effective_from <= now()
         ORDER BY (sku = $2) DESC, effective_from DESC
         LIMIT 1`,
        [lookupSkus, annualSku]
      )
      const row = pvRes.rows[0] as
        | undefined
        | { id: string; amount_eur: number; tax_regime: "non_vat" | "vat" }
      if (!row) {
        return NextResponse.json(
          {
            error: "Cenik za izbrani artikel trenutno ni aktiven.",
            code: "VALIDATION_ERROR",
          },
          { status: 409 }
        )
      }
      priceVersionId = row.id
      taxRegime = row.tax_regime
      if (!isAnnual && Number.isFinite(row.amount_eur)) {
        amountEur = row.amount_eur
      }

      // 7-day Bundle Delta Upgrade:
      // - pdf_report (14.90) or dxf_only (9.90) -> bundle_pdf_dxf (19.90)
      // - bundle_pdf_dxf (19.90) -> bundle_deep_opn (39.90) for exact 20.00 EUR delta
      // D4: Ownership check via user_id, claimed_user_id, or signed order token ONLY (never buyerEmail).
      const allowedUpgradeFromSkus =
        sku === "bundle_pdf_dxf"
          ? ["pdf_report", "dxf_only"]
          : sku === "bundle_deep_opn"
            ? ["bundle_pdf_dxf"]
            : null
      if (allowedUpgradeFromSkus && parcelEid?.trim() && upgradeFromOrderId) {
        const hasValidOrderToken = Boolean(
          orderToken &&
          verifyOrderAccessToken(
            orderToken,
            upgradeFromOrderId,
            parcelEid.trim()
          )
        )
        const prevRes = await client.query(
          `SELECT o.order_id,
                  pv.sku,
                  COALESCE(o.amount_charged_cents / 100.0, pv.amount::float8) AS prev_amount
           FROM ops.order_ext o
           JOIN pricing.price_version pv ON pv.id = o.price_version_id
           WHERE o.parcel_eid = $1
             AND o.payment_state = 'paid'
             AND pv.sku = ANY($5::text[])
             AND o.created_at >= now() - interval '7 days'
             AND o.order_id = $2::uuid
             AND (
               ($3::text IS NOT NULL AND (o.user_id = $3 OR o.claimed_user_id = $3))
               OR $4::boolean = true
             )
           ORDER BY COALESCE(o.amount_charged_cents / 100.0, pv.amount::float8) DESC, o.created_at DESC
           LIMIT 1`,
          [
            parcelEid.trim(),
            upgradeFromOrderId,
            sessionUserId,
            hasValidOrderToken,
            allowedUpgradeFromSkus,
          ]
        )
        const prev = prevRes.rows[0] as
          | undefined
          | { order_id: string; sku: string; prev_amount: number }
        if (prev && Number.isFinite(prev.prev_amount)) {
          const delta = Math.max(
            0,
            Number((catalogItem.amountEur - prev.prev_amount).toFixed(2))
          )
          if (delta > 0 && delta < catalogItem.amountEur) {
            amountEur = delta
            parentOrderId = prev.order_id
          }
        }
      }

      if (promoCode?.trim()) {
        const promoPreview = await validatePromoCode(promoCode, {
          sku,
          consume: false,
          client,
        })
        if (!promoPreview.valid) {
          return NextResponse.json(
            {
              error:
                promoPreview.errorMessage ??
                "Promocijska koda ni veljavna ali je potekla.",
              code: "INVALID_PROMO_CODE",
            },
            { status: 400 }
          )
        }
        const previewAmountEur = computePromoDiscountedAmount(
          amountEur,
          promoPreview.discountType ?? "free_100",
          promoPreview.discountValue ?? 100
        )
        if (previewAmountEur <= 0 && !buyerEmail?.trim()) {
          return NextResponse.json(
            {
              error:
                "Za 100 % promocijsko kodo (brez Stripe plačila) vnesite veljaven e-poštni naslov kupca za dostavo dostopa.",
              code: "VALIDATION_ERROR",
            },
            { status: 400 }
          )
        }
        appliedPromo = promoPreview
        amountEur = previewAmountEur
      }

      // Resolve/upsert company for Level 1/2/3 billing snapshot
      if (
        effectiveBillingMode === "company" &&
        !resolvedCompanyId &&
        companyName?.trim() &&
        taxNumber?.trim()
      ) {
        try {
          const normTax = normalizeSiTaxNumber(taxNumber.trim(), "SI")
          if (normTax) {
            const existingComp = await client.query(
              `SELECT id FROM ops.company WHERE tax_number = $1 LIMIT 1`,
              [normTax]
            )
            resolvedCompanyId =
              (existingComp.rows[0] as undefined | { id: string })?.id ?? null
            if (!resolvedCompanyId) {
              const insComp = await client.query(
                `INSERT INTO ops.company (
                   legal_name, normalized_name, country_code, tax_number,
                   address, postal_code, city, status, source
                 ) VALUES ($1, $2, 'SI', $3, $4, $5, $6, 'pending', 'customer_self')
                 RETURNING id`,
                [
                  companyName.trim(),
                  normalizeCompanyName(companyName.trim()),
                  normTax,
                  companyAddress?.trim() || null,
                  companyPostalCode?.trim() || null,
                  companyCity?.trim() || null,
                ]
              )
              resolvedCompanyId = (insComp.rows[0] as { id: string }).id
            }
          }
        } catch {
          // Invalid tax number format: keep snapshot without company row
        }
      }

      if (saveCompanyToBook && sessionUserId && resolvedCompanyId) {
        try {
          await client.query(
            `INSERT INTO ops.user_company (user_id, company_id, is_default)
             VALUES ($1, $2, false)
             ON CONFLICT (user_id, company_id) DO NOTHING`,
            [sessionUserId, resolvedCompanyId]
          )
        } catch {
          // Non-fatal
        }
      }

      // Duplicate subscription guard for B2B_SUBSCRIPTION_SKUS (same payment mode)
      if (
        B2B_SUBSCRIPTION_SKUS.has(annualSku) &&
        (sessionUserId || resolvedCompanyId)
      ) {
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
          : await client.query(
              `SELECT id
               FROM ops.subscription
               WHERE user_id = $1
                 AND company_id IS NULL
                 AND is_test_mode = $2
                 AND status IN ('active', 'trialing', 'past_due')
               LIMIT 1`,
              [sessionUserId, isTestMode]
            )
        if (activeSubRes.rows.length > 0) {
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

      const billingSnapshot =
        effectiveBillingMode === "company"
          ? {
              billingMode: "company",
              companyId: resolvedCompanyId,
              legalName: companyName?.trim() || null,
              taxNumber: taxNumber?.trim() || null,
              address: companyAddress?.trim() || null,
              postalCode: companyPostalCode?.trim() || null,
              city: companyCity?.trim() || null,
              buyerEmail: buyerEmail ?? null,
            }
          : {
              billingMode: "personal",
              buyerEmail: buyerEmail ?? null,
            }

      const isZeroEurPromo = Boolean(appliedPromo && amountEur <= 0)
      const effectivePaymentMethod: CheckoutPaymentMethod = isZeroEurPromo
        ? "promo_100"
        : paymentMethod

      const chargedCents = Math.round(amountEur * 100)
      const buyerEmailNormalized = buyerEmail?.trim().toLowerCase() || null
      const clientIp =
        req.headers.get("cf-connecting-ip")?.trim() ||
        req.headers.get("x-forwarded-for")?.split(",", 1)[0]?.trim() ||
        "unknown"
      const buyerCountryIp =
        req.headers.get("cf-ipcountry")?.trim().toUpperCase() ||
        buyerCountry?.trim().toUpperCase() ||
        null

      const consentText =
        "Strinjam se, da se digitalna vsebina dobavi takoj, in potrjujem, da s tem izgubim pravico do odstopa od pogodbe (135. člen ZVPot-1)."
      const consentHmacKey =
        process.env.CONSENT_HMAC_SECRET?.trim() ||
        process.env.ORDER_TOKEN_SECRET?.trim() ||
        "dev-geopodatki-consent-hmac"
      const consentTimestamp = new Date()
      const consentAt = zvpot1WaiverAccepted
        ? consentTimestamp.toISOString()
        : null
      const consentTextSha256 = zvpot1WaiverAccepted
        ? createHash("sha256").update(consentText, "utf8").digest("hex")
        : null
      const consentIpHmac = zvpot1WaiverAccepted
        ? createHmac("sha256", consentHmacKey)
            .update(clientIp, "utf8")
            .digest("hex")
        : null

      if (sessionUserId || resolvedCompanyId) {
        try {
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
            [sessionUserId, resolvedCompanyId, isTestMode]
          )
          existingStripeCustomerId =
            (
              custRes.rows[0] as
                | undefined
                | { stripe_customer_id?: string | null }
            )?.stripe_customer_id ?? null
        } catch {
          // Non-fatal: fall back to customer_email
        }
      }

      // Unified order persistence (blueprint §1.1): the shared command always
      // stores amount_charged_cents, the normalized effectiveSku (annual
      // `b2b_*_annual`), proforma_status='awaiting_payment' + RF reference for
      // SEPA, and pending subscription / credit-pack rows when applicable.
      const createdOrder = await createCheckoutOrder(
        client as unknown as PaymentPoolLike,
        {
          orderId,
          buyerType: "b2c",
          paymentMethod: effectivePaymentMethod,
          effectiveSku: annualSku,
          priceVersionId,
          amountChargedCents: chargedCents,
          taxRegime,
          isTestMode,
          userId: sessionUserId,
          companyId:
            effectiveBillingMode === "company" ? resolvedCompanyId : null,
          billingCompanyId:
            effectiveBillingMode === "company" ? resolvedCompanyId : null,
          parentOrderId,
          parcelEid: parcelEid ?? null,
          acquisition: enrichedAcquisition,
          billingSnapshot,
          buyerEmailNormalized,
          promoCodeId: appliedPromo?.promoCodeId ?? null,
          promoCode: appliedPromo?.code ?? null,
          consentAt,
          consentIpHmac,
          consentTextSha256,
          buyerCountryIp,
          eNaslov: eNaslov?.trim() || null,
          deepOpn: {
            applied: deepOpnApplied,
            datasetVersion: deepOpnDatasetVersion,
            coveredEids: deepOpnCoveredEids,
          },
          subscriptionStatus:
            isZeroEurPromo && catalogItem.segment === "business"
              ? "active"
              : null,
          creditsTotal: Object.hasOwn(CREDIT_PACK_TOTAL_BY_SKU, annualSku)
            ? CREDIT_PACK_TOTAL_BY_SKU[annualSku]
            : undefined,
        }
      )
      if (createdOrder.paymentReferenceRf) {
        sepaReferenceRf = createdOrder.paymentReferenceRf
      }
      // Consume 100% promo codes immediately only after createCheckoutOrder succeeds.
      // Partial promos (card/SEPA) are consumed in markOrderPaid once payment settles.
      if (isZeroEurPromo && appliedPromo?.promoCodeId && promoCode?.trim()) {
        const consumedPromo = await validatePromoCode(promoCode, {
          sku,
          consume: true,
          client,
        })
        if (!consumedPromo.valid) {
          return NextResponse.json(
            {
              error:
                consumedPromo.errorMessage ??
                "Promocijska koda je že porabljena ali je potekla.",
              code: "INVALID_PROMO_CODE",
            },
            { status: 400 }
          )
        }
      }
    } catch (err) {
      if (err instanceof CreditPackAuthRequiredError) {
        return NextResponse.json(
          {
            error: err.message,
            code: err.code,
          },
          { status: err.status }
        )
      }
      const pgErr = err as {
        code?: string
        constraint?: string
        detail?: string
        message?: string
      }
      console.error("[checkout] DB error:", {
        message: pgErr.message ?? "unknown",
        code: pgErr.code ?? null,
        constraint: pgErr.constraint ?? null,
        detail: pgErr.detail ?? null,
        parcelEid,
        sku,
      })

      return NextResponse.json(
        {
          error:
            "Baza naročil trenutno ni dosegljiva. Poskusite znova ali nam pišite na podpora@geopodatki.si.",
          code: "DB_UNAVAILABLE",
        },
        { status: 503 }
      )
    }
  } else if (promoCode?.trim()) {
    const promoPreview = await validatePromoCode(promoCode, {
      sku,
      consume: false,
    })
    if (!promoPreview.valid) {
      return NextResponse.json(
        {
          error:
            promoPreview.errorMessage ??
            "Promocijska koda ni veljavna ali je potekla.",
          code: "INVALID_PROMO_CODE",
        },
        { status: 400 }
      )
    }
    const previewAmountEur = computePromoDiscountedAmount(
      amountEur,
      promoPreview.discountType ?? "free_100",
      promoPreview.discountValue ?? 100
    )
    if (previewAmountEur <= 0 && !buyerEmail?.trim()) {
      return NextResponse.json(
        {
          error:
            "Za 100 % promocijsko kodo (brez Stripe plačila) vnesite veljaven e-poštni naslov kupca za dostavo dostopa.",
          code: "VALIDATION_ERROR",
        },
        { status: 400 }
      )
    }
    appliedPromo = promoPreview
    amountEur = previewAmountEur
  }

  if (appliedPromo && amountEur <= 0) {
    // Zero-EUR (free_100 / 100% discount): bypass Stripe & Minimax accounting_outbox, unlock immediately
    if (buyerEmail && conn) {
      try {
        const pgClient = (
          getAppDb(conn) as unknown as {
            $client?: {
              query: (sql: string, params?: unknown[]) => Promise<unknown>
            }
          }
        ).$client
        await pgClient?.query(
          `INSERT INTO core.job_queue (queue, dedupe_key, payload, run_at, max_attempts)
           VALUES ('email.order_paid', $1, $2::jsonb, now(), 5)
           ON CONFLICT (queue, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`,
          [
            `email.order_paid:${orderId}`,
            JSON.stringify({
              orderId,
              buyerEmail: buyerEmail.trim(),
              amountCents: 0,
            }),
          ]
        )
      } catch (err) {
        console.warn("[checkout] promo_100 email.order_paid enqueue failed", {
          orderId,
          error: err instanceof Error ? err.message : String(err),
        })
      }
    }

    const response = NextResponse.json({
      orderId,
      priceVersionId,
      taxRegime,
      paymentMethod: "promo_100",
      paymentState: "paid",
      amountEur: 0,
      promoCode: appliedPromo.code,
      unlocked: true,
      taxClause: NON_VAT_PRICE_LABEL,
      message:
        "Promocijska koda sprejeta: 100 % popust (0,00 €). Dostop je takoj odklenjen.",
    })

    try {
      const token = createEntitlementCookieValue(
        appliedPromo.code,
        "all",
        parcelEid?.trim() ? [parcelEid.trim()] : [],
        appliedPromo.maxUnlocks ?? 3
      )
      response.cookies.set(BETA_ENTITLEMENT_COOKIE, token, {
        httpOnly: true,
        secure:
          process.env.NODE_ENV === "production" &&
          process.env.DISABLE_HTTPS_REDIRECT !== "true",
        sameSite: "lax",
        path: "/",
        maxAge: 7 * 24 * 60 * 60,
      })
    } catch {
      // If signing secret is not configured in unit tests, order_ext paid_at + orderId still grants access
    }

    return response
  }

  if (isProd && paymentMethod === "card" && !stripeSecret) {
    return NextResponse.json(
      {
        error:
          "Kartično plačilo Stripe trenutno ni konfigurirano. Uporabite SEPA nakazilo na račun podjetja ali pišite na podpora@geopodatki.si.",
        code: "STRIPE_ERROR",
      },
      { status: 503 }
    )
  }

  if (paymentMethod === "bank_transfer") {
    const referenceSi00 =
      sepaReferenceRf ?? `SI00 ${orderId.slice(0, 8).toUpperCase()}`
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
      referenceSi00,
      `Plačilo ${catalogItem.nameSl}`,
    ].join("\n")

    if (buyerEmail && conn) {
      const appUrl =
        process.env.APP_PUBLIC_URL?.trim() || "https://geopodatki.si"
      const pgClient = (
        getAppDb(conn) as unknown as { $client?: MinimalPgQueryClient }
      ).$client
      const enqueued = await enqueueEmailJob(
        pgClient,
        {
          to: buyerEmail,
          templatePayload: {
            template: "order_sepa_instructions",
            orderId,
            amountEurCents: Math.round(amountEur * 100),
            iban,
            bic,
            recipientName,
            referenceSi00: referenceSi00,
            dueDateSl,
            epcQrPayload,
            accountUrl: `${appUrl}/racun`,
            buyerName: companyName?.trim() || null,
            buyerTaxNumber: taxNumber?.trim() || null,
            sku,
            billingCycle: parsed.data.billingCycle ?? null,
            parcelLabel:
              normalizedAllParcels.length > 1
                ? normalizedAllParcels.join(", ")
                : bodyParcelNumber?.trim() || null,
            koName: bodyKoId ? String(bodyKoId) : null,
          },
        },
        `sepa-instructions:${orderId}`
      )
      if (!enqueued) {
        console.warn("[checkout] SEPA instructions email not enqueued", {
          orderId,
          hasPgClient: Boolean(pgClient),
        })
      }
    }

    return NextResponse.json({
      orderId,
      priceVersionId,
      taxRegime,
      paymentMethod: "bank_transfer",
      paymentState: "awaiting_bank_transfer",
      amountEur,
      taxClause: NON_VAT_PRICE_LABEL,
      upn: {
        reference: referenceSi00,
        purpose: `Plačilo ${catalogItem.nameSl}`,
        termDays: 15,
      },
    })
  }

  if (stripeSecret) {
    try {
      const appUrl =
        process.env.APP_PUBLIC_URL?.trim() || "https://geopodatki.si"
      const isSubscription =
        catalogItem.segment === "business" &&
        sku !== PREPAID_PRO_SEPA_OPTION.sku &&
        !topupRule

      let successUrl =
        appUrl +
        "/api/checkout/return?order=" +
        encodeURIComponent(orderId) +
        "&session_id={CHECKOUT_SESSION_ID}&checkout=success&return_path=" +
        encodeURIComponent("/racun")
      if (SINGLE_PARCEL_SKUS.has(sku)) {
        let targetPath: string | null = null
        if (
          returnPath &&
          /^\/(?:sl|en)?\/?analiza\/\d+\/[^?#]+(?:\?[^#]*)?$/.test(
            returnPath.trim()
          )
        ) {
          targetPath = returnPath.trim()
        } else if (bodyKoId && normalizedPrimaryParcel) {
          targetPath = `/analiza/${String(bodyKoId)}/${encodeURIComponent(normalizedPrimaryParcel.replaceAll("/", "-"))}`
        } else if (parcelEid?.trim()) {
          const geo = getGeoPool()
          if (geo) {
            try {
              const pRes = await geo.query<{
                ko_id: number
                parcel_number: string
              }>(
                `SELECT ko_id, parcel_number FROM cadastre.parcels WHERE eid = $1 LIMIT 1`,
                [parcelEid.trim()]
              )
              const pRow = pRes.rows[0]
              if (pRow) {
                targetPath = `/analiza/${String(pRow.ko_id)}/${encodeURIComponent(pRow.parcel_number.replaceAll("/", "-"))}`
              }
            } catch {
              // Fall back to /racun if geo lookup fails
            }
          }
        }
        if (targetPath) {
          const parsedTarget = new URL(targetPath, appUrl)
          parsedTarget.searchParams.delete("token")
          parsedTarget.searchParams.delete("session_id")
          const cleanTarget = parsedTarget.pathname + parsedTarget.search
          successUrl =
            `${appUrl}/api/checkout/return?order=${encodeURIComponent(orderId)}` +
            "&session_id={CHECKOUT_SESSION_ID}&checkout=success" +
            `&return_path=${encodeURIComponent(cleanTarget)}`
        }
      }

      const params = new URLSearchParams({
        mode: isSubscription ? "subscription" : "payment",
        locale: "sl",
        client_reference_id: orderId,
        success_url: successUrl,
        cancel_url: `${appUrl}/cenik?checkout=cancelled`,
        "line_items[0][quantity]": "1",
        "line_items[0][price_data][currency]": "eur",
        "line_items[0][price_data][unit_amount]": String(
          Math.round(amountEur * 100)
        ),
        "line_items[0][price_data][product_data][name]": parentOrderId
          ? `Nadgradnja: ${catalogItem.nameSl}`
          : catalogItem.nameSl,
        "metadata[order_id]": orderId,
        "metadata[sku]": annualSku,
      })
      if (existingStripeCustomerId) {
        params.set("customer", existingStripeCustomerId)
      } else if (buyerEmail) {
        params.set("customer_email", buyerEmail)
      }
      if (isSubscription) {
        params.set(
          "line_items[0][price_data][recurring][interval]",
          isAnnual || billingCycle === "annual" || sku.endsWith("_annual")
            ? "year"
            : "month"
        )
        params.set("subscription_data[metadata][order_id]", orderId)
      } else {
        params.set("payment_intent_data[metadata][order_id]", orderId)
      }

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
      if (stripeRes.ok) {
        const session = (await stripeRes.json()) as {
          id?: string
          url?: string
          customer?: string | null
          subscription?: string | null
        }
        if (conn && (session.id || session.customer || session.subscription)) {
          try {
            const db = getAppDb(conn) as unknown as {
              $client?: DrizzleSessionClient
              session?: { client?: DrizzleSessionClient }
            }
            const client = db.$client ?? db.session?.client
            await client?.query(
              `UPDATE ops.order_ext
               SET stripe_session_id = COALESCE($2, stripe_session_id),
                   stripe_customer_id = COALESCE($3, stripe_customer_id),
                   stripe_subscription_id = COALESCE($4, stripe_subscription_id)
               WHERE order_id = $1`,
              [
                orderId,
                session.id ?? null,
                session.customer ?? null,
                session.subscription ?? null,
              ]
            )
          } catch {
            // Webhook will also backfill customer/subscription IDs
          }
        }
        if (session.url) {
          return NextResponse.json({
            orderId,
            priceVersionId,
            taxRegime,
            paymentMethod: "card",
            paymentState: "pending",
            amountEur,
            taxClause: NON_VAT_PRICE_LABEL,
            checkoutUrl: session.url,
          })
        }
      } else {
        let stripeErrText = ""
        try {
          stripeErrText = await stripeRes.text()
        } catch {
          stripeErrText = ""
        }
        console.error(
          "[checkout] Stripe session error:",
          stripeRes.status,
          stripeErrText.slice(0, 200)
        )

        return NextResponse.json(
          {
            error:
              "Plačilni sistem Stripe trenutno ni odziven. Poskusite znova ali nam pišite na podpora@geopodatki.si.",
            code: "STRIPE_ERROR",
          },
          { status: 502 }
        )
      }
    } catch (err) {
      console.error(
        "[checkout] Stripe request failed:",
        err instanceof Error ? err.message : "unknown"
      )

      return NextResponse.json(
        {
          error:
            "Povezava s plačilnim sistemom Stripe ni uspela. Poskusite znova ali nam pišite na podpora@geopodatki.si.",
          code: "STRIPE_ERROR",
        },
        { status: 502 }
      )
    }
  }

  return NextResponse.json({
    orderId,
    priceVersionId,
    taxRegime,
    paymentMethod: "card",
    paymentState: "pending",
    amountEur,
    taxClause: NON_VAT_PRICE_LABEL,
    demoMode: true,
    message:
      "Testni način (Stripe ključ ni aktiven): naročilo je zabeleženo za pregled.",
    stripeMetadata: {
      order_id: orderId,
      price_version_id: priceVersionId,
      parcel_eid: parcelEid ?? null,
      acquisition: JSON.stringify(enrichedAcquisition),
    },
  })
}
