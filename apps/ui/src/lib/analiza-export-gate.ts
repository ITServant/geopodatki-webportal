import {
  buildParcelReport,
  FeatureFlaggedUrszrAdapter,
  getAllowedSkusForArtifactAndArchetype,
  isArtifactAllowedForArchetype,
  SKU_ARCHETYPE_MATRIX,
  type EntitlementArtifact,
  type GeoSqlClient,
  type ParcelReportV1,
  PartialHazardAdapter,
  type PropertyArchetype,
  resolveDeepOpnForParcel,
  resolveDrsvAndMkHazards,
  type ElaborateV1,
} from "@itservant/mod-cadastre"
import {
  B2B_QUOTA_TIERS,
  consumeMonthlyReportQuota,
  isFeatureEnabled,
  redeemVpogled,
  resolveFeatureEntitlement,
  resolveTierFromSku,
  type B2bQuotaSku,
  type FeatureEntitlementRow,
  type FeatureKey,
  type PaymentPoolLike,
} from "@itservant/mod-ops"
import { getAppDb } from "@repo/db"

import {
  parseOrderAccessToken,
  verifyOrderAccessToken,
} from "@/lib/order-access-token"

import {
  extractZkgjiUtilityDistances,
  fetchZkgjiVectorLinesForSummary,
  type ZkgjiVectorFeature,
} from "./atlas-snapshots"
import { getGeoPool } from "./geo-db"
import { getFreeParcelSummary } from "./geo-summary"
import {
  trackParcelInEntitlementCookie,
  verifyEntitlementCookieValue,
} from "./promo-entitlement"

export type GeoParcelFound = Extract<
  NonNullable<Awaited<ReturnType<typeof getFreeParcelSummary>>>,
  { kind: "found" }
>

export interface DrizzleSessionClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const B2B_SUBSCRIPTION_SKUS = [
  "b2b_pro_monthly",
  "b2b_pro_plus_monthly",
  "b2b_studio_monthly",
  "b2b_pro_annual",
  "b2b_pro_plus_annual",
  "b2b_studio_annual",
  "b2b_pro_prepaid_6m",
] as const

export async function recordB2bParcelUnlock(
  client: DrizzleSessionClient,
  input: {
    companyId: string
    userId?: string | null
    parcelEid: string
    monthlyLimit: number
    sku?: B2bQuotaSku
    periodYm?: string
  }
): Promise<{
  allowed: boolean
  alreadyUnlocked: boolean
  used: number
  limit: number
}> {
  const nowDate = new Date()
  const periodYm = input.periodYm ?? nowDate.toISOString().slice(0, 7)

  const logRes = await client.query(
    `INSERT INTO ops.b2b_usage_parcel_log (company_id, period_ym, parcel_eid, user_id)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (company_id, period_ym, parcel_eid) DO NOTHING
     RETURNING parcel_eid`,
    [input.companyId, periodYm, input.parcelEid, input.userId ?? null]
  )

  if (logRes.rows.length === 0) {
    const usageRes = await client.query(
      `SELECT reports_used FROM ops.b2b_usage_monthly WHERE company_id = $1 AND period_ym = $2 LIMIT 1`,
      [input.companyId, periodYm]
    )
    const used = Number(
      (usageRes.rows[0] as undefined | { reports_used?: number })
        ?.reports_used ?? 0
    )

    return {
      allowed: true,
      alreadyUnlocked: true,
      used,
      limit: input.monthlyLimit,
    }
  }

  const quotaResult = await consumeMonthlyReportQuota(
    {
      query: async <T = Record<string, unknown>>(
        text: string,
        params?: unknown[]
      ) => {
        const res = await client.query(text, params)

        return { rows: res.rows as T[] }
      },
    },
    {
      companyId: input.companyId,
      sku: input.sku ?? "b2b_pro_monthly",
      periodKey: periodYm,
    }
  )

  if (!quotaResult.allowed) {
    await client.query(
      `DELETE FROM ops.b2b_usage_parcel_log WHERE company_id = $1 AND period_ym = $2 AND parcel_eid = $3`,
      [input.companyId, periodYm, input.parcelEid]
    )

    return {
      allowed: false,
      alreadyUnlocked: false,
      used: quotaResult.used,
      limit: input.monthlyLimit,
    }
  }

  return {
    allowed: true,
    alreadyUnlocked: false,
    used: quotaResult.used,
    limit: input.monthlyLimit,
  }
}

export type { EntitlementArtifact }

/**
 * Maps legacy `EntitlementArtifact` values to canonical `ops.feature_entitlement` keys.
 */
export function resolveArtifactFeatureKey(
  artifact: EntitlementArtifact
): FeatureKey {
  if (artifact === "dxf" || artifact === "gpkg") {
    return "dxf_gpkg_export"
  }
  if (artifact === "deep_opn") {
    return "deep_opn_articles"
  }
  if (artifact === "pdf_report" || artifact === "pdf_report_investor") {
    return "pdf_v4_audited"
  }

  return "summary_web"
}

/**
 * Server-side canonical gate helper backed by `ops.feature_entitlement`.
 */
export function isSkuFeatureAllowed(
  sku: string | null | undefined,
  featureKey: FeatureKey,
  overrides?: readonly FeatureEntitlementRow[]
): boolean {
  return isFeatureEnabled(featureKey, resolveTierFromSku(sku), overrides)
}

export { resolveFeatureEntitlement }

export const SKU_ENTITLEMENTS: Record<string, readonly EntitlementArtifact[]> =
  Object.fromEntries(
    Object.entries(SKU_ARCHETYPE_MATRIX).map(([sku, entry]) => [
      sku,
      entry.allowedArtifacts,
    ])
  )

export function getAllowedSkusForArtifact(
  artifact: EntitlementArtifact,
  archetype?: PropertyArchetype | null
): string[] {
  return getAllowedSkusForArtifactAndArchetype(artifact, archetype)
}

export function archetypeAllows(
  artifact: EntitlementArtifact,
  archetype?: PropertyArchetype | null
): boolean {
  return isArtifactAllowedForArchetype(artifact, archetype)
}

export interface EntitlementPrincipal {
  orderId: string | null
  orderToken?: string | null
  parcelKey?: string
  alternateParcelEids?: readonly string[]
  alternateParcelKeys?: readonly string[]
  entitlementCookie?: string | null
  sessionUserId?: string | null
  sessionEmail?: string | null
  sessionEmailVerified?: boolean
  consumeQuota?: boolean
}

export interface AssertEntitlementResult {
  allowed: boolean
  status: 200 | 402 | 403
  reason?:
    | "PAYMENT_REQUIRED"
    | "MISSING_ARTIFACT_ENTITLEMENT"
    | "ARCHETYPE_FORBIDDEN_ARTIFACT"
  upgradePromptSl?: string
  updatedPromoCookie?: string
}

export async function assertEntitlement(
  principal: EntitlementPrincipal,
  artifact: EntitlementArtifact,
  parcelEid: string,
  archetype?: PropertyArchetype | null
): Promise<AssertEntitlementResult> {
  if (!archetypeAllows(artifact, archetype)) {
    return {
      allowed: false,
      status: 403,
      reason: "ARCHETYPE_FORBIDDEN_ARTIFACT",
      upgradePromptSl:
        "Izvoz DXF, GPKG ali globinskega OPN za etažno lastnino (stanovanje) ni na voljo.",
    }
  }

  const allowedSkus = getAllowedSkusForArtifact(artifact, archetype)
  const check = await checkAnalizaEntitlement({
    orderId: principal.orderId,
    orderToken: principal.orderToken,
    parcelEid,
    parcelKey: principal.parcelKey,
    alternateParcelEids: principal.alternateParcelEids,
    alternateParcelKeys: principal.alternateParcelKeys,
    allowedSkus,
    entitlementCookie: principal.entitlementCookie,
    sessionUserId: principal.sessionUserId,
    sessionEmail: principal.sessionEmail,
    sessionEmailVerified: principal.sessionEmailVerified,
    consumeQuota: principal.consumeQuota,
    requireGodModeForPromo: artifact === "deep_opn",
    needsDeepOpn: artifact === "deep_opn",
  })

  if (check.unlocked) {
    return {
      allowed: true,
      status: 200,
      updatedPromoCookie: check.updatedPromoCookie,
    }
  }

  const hasCredential = Boolean(
    principal.orderId || principal.sessionUserId || principal.entitlementCookie
  )

  return {
    allowed: false,
    status: hasCredential ? 403 : 402,
    reason: hasCredential ? "MISSING_ARTIFACT_ENTITLEMENT" : "PAYMENT_REQUIRED",
    upgradePromptSl: hasCredential
      ? "Vaš trenutni paket ne vključuje izbranega dokumenta. Nadgradite paket za prenos."
      : "Za prenos dokumentacije odklenite analizo parcele.",
  }
}

export async function resolveBuildingLinkedParcels(
  koId: number,
  stavbaId: number,
  stavbaEid: string,
  fallbackParcelEid?: string | null,
  fallbackParcelNumber?: string | null
): Promise<{ parcelEids: string[]; parcelKeys: string[] }> {
  const eidSet = new Set<string>()
  const keySet = new Set<string>()
  if (fallbackParcelEid?.trim()) eidSet.add(fallbackParcelEid.trim())
  if (fallbackParcelNumber?.trim()) {
    keySet.add(`${String(koId)}:${fallbackParcelNumber.trim()}`)
  }

  const geo = getGeoPool()
  if (geo) {
    try {
      const res = await geo.query<{
        parcel_eid: string | null
        ko_id: number | null
        parcel_number: string | null
      }>(
        `SELECT DISTINCT
           COALESCE(bp.parcel_eid, p.eid) AS parcel_eid,
           bp.ko_id,
           bp.parcel_number
         FROM cadastre.building_parcels bp
         LEFT JOIN cadastre.parcels p
           ON p.ko_id = bp.ko_id AND p.parcel_number = bp.parcel_number
         WHERE bp.stavba_eid = $1
            OR (bp.ko_id = $2 AND bp.st_stavbe = $3)`,
        [stavbaEid, koId, String(stavbaId)]
      )
      for (const row of res.rows) {
        if (row.parcel_eid?.trim()) eidSet.add(row.parcel_eid.trim())
        if (row.ko_id && row.parcel_number?.trim()) {
          keySet.add(`${String(row.ko_id)}:${row.parcel_number.trim()}`)
        }
      }
    } catch {
      // Best-effort lookup; keep fallback parcel
    }
  }

  return {
    parcelEids: Array.from(eidSet),
    parcelKeys: Array.from(keySet),
  }
}

export interface ResolveParcelEntitlementInput {
  client: DrizzleSessionClient
  sessionUserId: string
  sessionEmail?: string | null
  sessionEmailVerified?: boolean
  candidateEids: readonly string[]
  allowedSkus: readonly string[]
  parcelEid: string
  consumeQuota?: boolean
  needsDeepOpn?: boolean
}

export async function resolveParcelEntitlement(
  input: ResolveParcelEntitlementInput
): Promise<{ unlocked: boolean }> {
  const { client, sessionUserId, candidateEids, allowedSkus } = input
  const verifiedEmail =
    input.sessionEmailVerified && input.sessionEmail?.trim()
      ? input.sessionEmail.trim().toLowerCase()
      : null

  // Idempotent auto-claim of guest orders when the buyer has a verified email.
  if (verifiedEmail) {
    try {
      await client.query(
        `UPDATE ops.order_ext
         SET claimed_user_id = $1
         WHERE buyer_email_normalized = lower(trim($2))
           AND claimed_user_id IS NULL
           AND access_revoked_at IS NULL`,
        [sessionUserId, verifiedEmail]
      )
    } catch {
      // Non-fatal: the read queries below still match buyer_email_normalized
    }
  }

  // Permanent per-parcel idempotency (D11): an already-unlocked parcel
  // (own scope or any active company scope) passes without any deduction,
  // and `deep_opn` still requires a deep-tier unlock.
  const memberRes = await client.query(
    `SELECT cm.company_id
     FROM ops.company_member cm
     WHERE cm.user_id = $1 AND cm.status = 'active'`,
    [sessionUserId]
  )
  const companyIds = (memberRes.rows as { company_id: string }[]).map(
    (r) => r.company_id
  )
  const needsDeepOpn = Boolean(input.needsDeepOpn)
  const unlockRes = await client.query(
    `SELECT 1
     FROM ops.parcel_unlock
     WHERE (user_id = $1 OR company_id = ANY($2::uuid[]))
       AND parcel_eid = ANY($3::text[])
       AND (NOT $4::boolean OR tier_includes_deep_opn)
     LIMIT 1`,
    [sessionUserId, companyIds, [...candidateEids], needsDeepOpn]
  )
  if (unlockRes.rows.length > 0) {
    return { unlocked: true }
  }

  const b2cRes = await client.query(
    `SELECT o.order_id, o.claimed_user_id
     FROM ops.order_ext o
     JOIN pricing.price_version pv ON pv.id = o.price_version_id
     WHERE (
         o.user_id = $1
         OR o.claimed_user_id = $1
         OR ($4::text IS NOT NULL AND o.buyer_email_normalized = lower(trim($4::text)))
       )
       AND o.payment_state = 'paid'
       AND o.access_revoked_at IS NULL
       AND pv.sku = ANY($2)
       AND (
         o.parcel_eid = ANY($3::text[])
         OR COALESCE(o.deep_opn_covered_eids, ARRAY[]::text[]) && $3::text[]
       )
     LIMIT 1`,
    [sessionUserId, [...allowedSkus], [...candidateEids], verifiedEmail]
  )
  const b2cRow = b2cRes.rows[0] as
    | undefined
    | { order_id: string; claimed_user_id: string | null }
  if (b2cRow) {
    return { unlocked: true }
  }

  const subRes = await client.query(
    `SELECT o.order_id, o.company_id, pv.sku
     FROM ops.order_ext o
     JOIN pricing.price_version pv ON pv.id = o.price_version_id
     WHERE o.payment_state = 'paid'
       AND o.access_revoked_at IS NULL
       AND (o.subscription_status IS NULL OR o.subscription_status IN ('active', 'trialing'))
       AND (o.current_period_end IS NULL OR o.current_period_end > now())
       AND pv.sku = ANY($2)
       AND o.created_at >= now() - interval '366 days'
       AND (
         o.user_id = $1
         OR o.claimed_user_id = $1
         OR ($3::text IS NOT NULL AND o.buyer_email_normalized = lower(trim($3::text)))
         OR o.company_id IN (
           SELECT cm.company_id
           FROM ops.company_member cm
           WHERE cm.user_id = $1 AND cm.status = 'active'
         )
       )
     ORDER BY o.created_at DESC
     LIMIT 1`,
    [sessionUserId, [...B2B_SUBSCRIPTION_SKUS], verifiedEmail]
  )
  const sub = subRes.rows[0] as
    | undefined
    | { order_id: string; company_id: string | null; sku: string }
  if (sub) {
    // Limits are single-sourced from ENTITLEMENT_MATRIX via B2B_QUOTA_TIERS
    // (D10: b2b_pro_prepaid_6m = 7/mo, no hardcoded 30/60 divergence).
    const limits = B2B_QUOTA_TIERS[sub.sku as B2bQuotaSku] ?? null
    const monthlyLimit = limits?.monthlyReports ?? 0
    const deepOpnIncluded = limits?.deepOpnIncluded ?? false
    const tierAllowsArtifact = !needsDeepOpn || deepOpnIncluded
    // Strict allowedSkus intersection already filtered `pv.sku = ANY($2)`.
    if (monthlyLimit > 0 && tierAllowsArtifact) {
      if (sub.company_id) {
        // Idempotently ensure the subscriber has an active owner row in
        // ops.company_member when matched by user_id/claimed_user_id/verified email.
        try {
          await client.query(
            `INSERT INTO ops.company_member (
               company_id, user_id, invited_email, role, status,
               invited_by, invited_at, accepted_at
             )
             VALUES ($1, $2, COALESCE($3, ''), 'owner', 'active', $2, now(), now())
             ON CONFLICT DO NOTHING`,
            [sub.company_id, sessionUserId, verifiedEmail]
          )
        } catch {
          // Non-fatal: redeemVpogled / usage check proceeds below
        }

        if (input.consumeQuota) {
          // Atomic redemption (permanent parcel_unlock idempotency + quota
          // lock) is shared with POST /API/analiza/redeem (D10/D11).
          const redeemRes = await redeemVpogled(
            client as unknown as PaymentPoolLike,
            {
              userId: sessionUserId,
              companyId: sub.company_id,
              parcelEid: input.parcelEid,
              needsDeepOpn,
            }
          )
          if (
            redeemRes.kind === "unlocked" ||
            redeemRes.kind === "already_unlocked"
          ) {
            return { unlocked: true }
          }
        } else {
          const nowDate = new Date()
          const ym = nowDate.toISOString().slice(0, 7)
          const usageRes = await client.query(
            `SELECT reports_used
             FROM ops.b2b_usage_monthly
             WHERE company_id = $1 AND period_ym = $2
             LIMIT 1`,
            [sub.company_id, ym]
          )
          const used = Number(
            (usageRes.rows[0] as undefined | { reports_used?: number })
              ?.reports_used ?? 0
          )
          if (used < monthlyLimit) {
            return { unlocked: true }
          }
        }
      } else {
        // Personal B2B quota path when company_id IS NULL: track monthly
        // distinct parcel unlocks in ops.parcel_unlock scoped to user:<id>.
        const personalScopeKey = `user:${sessionUserId}`
        const usedRes = await client.query(
          `SELECT COUNT(DISTINCT parcel_eid)::int AS used
           FROM ops.parcel_unlock
           WHERE scope_key = $1
             AND created_at >= date_trunc('month', now())`,
          [personalScopeKey]
        )
        const used = Number(
          (usedRes.rows[0] as undefined | { used?: number })?.used ?? 0
        )
        if (used < monthlyLimit) {
          if (input.consumeQuota) {
            try {
              await client.query(
                `INSERT INTO ops.parcel_unlock (
                   scope_key, company_id, user_id, actor_user_id,
                   parcel_eid, tier_includes_deep_opn, source
                 )
                 VALUES ($1, NULL, $2, $2, $3, $4, 'subscription')
                 ON CONFLICT (scope_key, parcel_eid) DO UPDATE
                   SET tier_includes_deep_opn =
                     ops.parcel_unlock.tier_includes_deep_opn OR EXCLUDED.tier_includes_deep_opn`,
                [
                  personalScopeKey,
                  sessionUserId,
                  input.parcelEid,
                  deepOpnIncluded,
                ]
              )
            } catch {
              return { unlocked: false }
            }
          }

          return { unlocked: true }
        }
      }
    }
  }

  return { unlocked: false }
}

export async function checkAnalizaEntitlement(input: {
  orderId: string | null
  orderToken?: string | null
  parcelEid: string
  parcelKey?: string
  alternateParcelEids?: readonly string[]
  alternateParcelKeys?: readonly string[]
  allowedSkus: readonly string[]
  entitlementCookie?: string | null
  sessionUserId?: string | null
  sessionEmail?: string | null
  sessionEmailVerified?: boolean
  consumeQuota?: boolean
  requireGodModeForPromo?: boolean
  /** True when the requested artifact is `deep_opn` (strict tier intersection). */
  needsDeepOpn?: boolean
}): Promise<{ unlocked: boolean; updatedPromoCookie?: string }> {
  const candidateEids = Array.from(
    new Set(
      [input.parcelEid, ...(input.alternateParcelEids ?? [])]
        .map((e) => e.trim())
        .filter(Boolean)
    )
  )
  const primaryKey = input.parcelKey ?? input.parcelEid
  const candidateKeys = Array.from(
    new Set([...(input.alternateParcelKeys ?? []), primaryKey].filter(Boolean))
  )

  if (input.entitlementCookie) {
    const verifiedCookie = verifyEntitlementCookieValue(input.entitlementCookie)
    if (
      verifiedCookie.valid &&
      (!input.requireGodModeForPromo || verifiedCookie.godMode) &&
      (verifiedCookie.godMode ||
        candidateKeys.some((k) =>
          (verifiedCookie.unlockedParcels ?? []).includes(k)
        ))
    ) {
      return { unlocked: true }
    }

    const cookieCheck = trackParcelInEntitlementCookie(
      input.entitlementCookie,
      primaryKey
    )
    if (
      cookieCheck.valid &&
      (!input.requireGodModeForPromo || cookieCheck.godMode)
    ) {
      return {
        unlocked: true,
        updatedPromoCookie: cookieCheck.updatedCookieValue,
      }
    }
  }

  const conn = process.env.DATABASE_URL_APP?.trim()
  if (!conn) {
    return { unlocked: false }
  }

  const db = getAppDb(conn) as unknown as {
    $client?: DrizzleSessionClient
    session?: { client?: DrizzleSessionClient }
  }
  const client = db.$client ?? db.session?.client
  if (!client) {
    return { unlocked: false }
  }

  // Verify and extract { orderId, parcelEid } directly from the signed
  // gp_order_access token/cookie even when ?order= is absent from the URL.
  const parsedOrderToken = parseOrderAccessToken(input.orderToken)
  const effectiveOrderId =
    input.orderId && UUID_RE.test(input.orderId)
      ? input.orderId
      : parsedOrderToken?.orderId && UUID_RE.test(parsedOrderToken.orderId)
        ? parsedOrderToken.orderId
        : null

  if (effectiveOrderId && UUID_RE.test(effectiveOrderId)) {
    const tokenValid =
      Boolean(input.orderToken?.trim()) &&
      (candidateEids.some((eid) =>
        verifyOrderAccessToken(input.orderToken, effectiveOrderId, eid)
      ) ||
        Boolean(
          parsedOrderToken &&
          parsedOrderToken.orderId === effectiveOrderId &&
          !parsedOrderToken.parcelEid
        ))
    if (tokenValid) {
      try {
        const res = await client.query(
          `SELECT o.order_id
           FROM ops.order_ext o
           JOIN pricing.price_version pv ON pv.id = o.price_version_id
           WHERE o.order_id = $1
             AND o.payment_state = 'paid'
             AND o.access_revoked_at IS NULL
             AND pv.sku = ANY($3)
             AND (
               o.parcel_eid = ANY($2::text[])
               OR COALESCE(o.deep_opn_covered_eids, ARRAY[]::text[]) && $2::text[]
             )
           LIMIT 1`,
          [effectiveOrderId, candidateEids, [...input.allowedSkus]]
        )
        if (res.rows.length > 0) {
          return { unlocked: true }
        }
      } catch {
        // Fall through to subscription check
      }
    }
  }

  if (input.sessionUserId) {
    try {
      return await resolveParcelEntitlement({
        client,
        sessionUserId: input.sessionUserId,
        sessionEmail: input.sessionEmail,
        sessionEmailVerified: input.sessionEmailVerified,
        candidateEids,
        allowedSkus: input.allowedSkus,
        parcelEid: input.parcelEid,
        consumeQuota: input.consumeQuota,
        needsDeepOpn: input.needsDeepOpn,
      })
    } catch {
      return { unlocked: false }
    }
  }

  return { unlocked: false }
}

export async function verifyPaidParcelEntitlement(input: {
  orderId: string | null
  parcelEid: string
  parcelKey?: string
  allowedSkus: readonly string[]
  entitlementCookie?: string | null
  sessionUserId?: string | null
}): Promise<boolean> {
  const res = await checkAnalizaEntitlement(input)

  return res.unlocked
}

type CutoffStatus = "proposed" | "enacted" | "superseded"

interface LegalizationCutoffMeta {
  status: CutoffStatus
  filingHorizon: string
  expiresAt: number
}

let cutoffMetaCache: LegalizationCutoffMeta | null = null

async function getLegalizationCutoffMeta(): Promise<LegalizationCutoffMeta> {
  const now = Date.now()
  if (cutoffMetaCache && cutoffMetaCache.expiresAt > now) {
    return cutoffMetaCache
  }
  const pool = getGeoPool()
  if (pool) {
    try {
      const res = await pool.query<{
        status: CutoffStatus
        filing_horizon: string | null
      }>(
        `SELECT status, filing_horizon::text
         FROM cadastre_meta.legalization_cutoff
         WHERE id = 'gz1c_existence_2005'
         LIMIT 1`
      )
      const row = res.rows[0]
      if (row) {
        cutoffMetaCache = {
          status: row.status,
          filingHorizon: row.filing_horizon ?? "2028-12-31",
          expiresAt: now + 60 * 60 * 1000,
        }

        return cutoffMetaCache
      }
    } catch {
      // Fallback below
    }
  }

  return {
    status: "enacted",
    filingHorizon: "2028-12-31",
    expiresAt: now + 60 * 1000,
  }
}

export async function buildParcelReportFromSummary(
  summary: GeoParcelFound,
  options?: { zkgjiFeatures?: ZkgjiVectorFeature[] }
): Promise<ParcelReportV1> {
  const pool = getGeoPool()
  const geoSql: GeoSqlClient | null = pool
    ? {
        query: async <T = Record<string, unknown>>(
          text: string,
          params?: unknown[]
        ) => {
          const r = await pool.query(text, params)

          return { rows: r.rows as T[] }
        },
      }
    : null

  const fallbackAdapter = new PartialHazardAdapter()
  const urszrAdapter = new FeatureFlaggedUrszrAdapter({ enabled: false })
  const [drsvResolution, deepOpn, urszr, cutoffMeta, zkgjiFeatures] =
    await Promise.all([
      (async () => {
        const rings =
          summary.linkedParcels && summary.linkedParcels.length > 1
            ? summary.linkedParcels
                .map((lp) => lp.ringD96)
                .filter(
                  (r): r is [number, number][] =>
                    Array.isArray(r) && r.length >= 3
                )
            : [summary.parcelRingD96]
        const results = await Promise.all(
          rings.map((ring) =>
            resolveDrsvAndMkHazards({
              geoSql,
              parcelEid: summary.eid,
              parcelAreaM2: summary.areaOfficialM2,
              parcelRingD96: ring,
              centroidD96TM: [summary.centroidD96X, summary.centroidD96Y],
            })
          )
        )
        const first = results[0]!
        const deduped = new Map<string, (typeof first.items)[number]>()
        for (const res of results) {
          for (const item of res.items) {
            const key = `${item.domain}:${item.serviceLayerKey}:${item.labelSl}`
            if (!deduped.has(key)) deduped.set(key, item)
          }
        }

        return {
          ...first,
          items: Array.from(deduped.values()),
        }
      })(),
      resolveDeepOpnForParcel({
        geoSql,
        municipality: summary.municipality,
        centroidD96TM: [summary.centroidD96X, summary.centroidD96Y],
        nrpCodes: summary.nrpSplit.map((n) => n.code),
        koId: summary.koId,
        parcelEids: [summary.eid],
        parcelNumbers:
          summary.linkedParcels && summary.linkedParcels.length > 0
            ? summary.linkedParcels.map((lp) => lp.parcelNumber).filter(Boolean)
            : [summary.parcelNumber],
      }),
      urszrAdapter.lookupByParcel(summary.eid),
      getLegalizationCutoffMeta(),
      options?.zkgjiFeatures !== undefined
        ? Promise.resolve(options.zkgjiFeatures)
        : (async () => {
            try {
              return await fetchZkgjiVectorLinesForSummary(summary)
            } catch {
              return []
            }
          })(),
    ])

  const arsoRaw = await fallbackAdapter.lookupByParcel(summary.eid)
  const floodHit = drsvResolution.items.find((i) => i.domain === "flood")
  const landslideHit = drsvResolution.items.find(
    (i) => i.domain === "landslide"
  )
  const vvoHit = drsvResolution.items.find(
    (i) => i.domain === "water_protection"
  )
  const naturaHit = drsvResolution.items.find(
    (i) => i.serviceLayerKey === "drsv_natura2000_5667"
  )
  const heritageHits = drsvResolution.items.filter(
    (i) => i.domain === "heritage"
  )

  const arso = {
    ...arsoRaw,
    hazardsCompleteness:
      drsvResolution.status === "ok"
        ? ("complete" as const)
        : ("unavailable" as const),
    landslideRisk:
      landslideHit?.detailSl ?? landslideHit?.labelSl ?? arsoRaw.landslideRisk,
    waterProtectionVvo:
      vvoHit?.detailSl ??
      summary.regimes?.waterProtectionVvo ??
      arsoRaw.waterProtectionVvo,
    floodHazard:
      floodHit?.detailSl ??
      floodHit?.labelSl ??
      summary.regimes?.floodHazard ??
      arsoRaw.floodHazard,
    natura2000:
      Boolean(naturaHit) || summary.regimes?.natura2000 || arsoRaw.natura2000,
  }

  const mapUtilityKind = (
    raw: string
  ):
    | "road"
    | "water"
    | "wastewater"
    | "electricity"
    | "gas"
    | "district_heating"
    | "telecom"
    | null => {
    const l = raw.toLowerCase()
    if (l.includes("cest") || l === "road") return "road"
    if (l.includes("plin") || l === "gas") return "gas"
    if (
      l.includes("vročevod") ||
      l.includes("vrocevod") ||
      l.includes("toplovod") ||
      l.includes("toplot") ||
      l.includes("daljinsk") ||
      l === "district_heating"
    ) {
      return "district_heating"
    }
    if (l.includes("kanal") || l === "wastewater") return "wastewater"
    if (l.includes("elektr") || l === "electricity") return "electricity"
    if (l.includes("telekom") || l.includes("komunikac") || l === "telecom") {
      return "telecom"
    }
    if (l.includes("vod") || l === "water") return "water"

    return null
  }

  const fallbackForest =
    summary.nrpSplit.some(
      (n) =>
        n.code.toUpperCase().startsWith("G") ||
        n.label.toLowerCase().includes("gozd")
    ) ||
    (summary.dejanskaRaba ?? []).some((d) =>
      d.label.toLowerCase().includes("gozd")
    )
      ? "Gozdno zemljišče"
      : null

  const fallbackAgri = summary.nrpSplit.some((n) =>
    n.code.toUpperCase().startsWith("K1")
  )
    ? ("K1" as const)
    : summary.nrpSplit.some((n) => n.code.toUpperCase().startsWith("K2"))
      ? ("K2" as const)
      : null

  const evrdMerged = Array.from(
    new Set([
      ...(summary.regimes?.evrdHeritage ?? []),
      ...heritageHits.map((h) => h.detailSl ?? h.labelSl),
    ])
  )

  return buildParcelReport(summary.eid, {
    sql: geoSql ?? undefined,
    data: {
      snapshotId: "gurs-kn-2026-12",
      eid: summary.eid,
      koId: summary.koId,
      koName: summary.koName,
      parcelNumber: summary.parcelNumber,
      municipality: summary.municipality,
      areaOfficialM2: summary.areaOfficialM2,
      areaGeomM2: summary.areaGeomM2,
      centroidD96TM: [summary.centroidD96X, summary.centroidD96Y],
      boundaryStatus: summary.boundaryStatus,
      parcelRingD96: summary.parcelRingD96,
      geometry: {
        maxInscribedRectWM: summary.inscribedRect?.widthM ?? null,
        maxInscribedRectHM: summary.inscribedRect?.heightM ?? null,
        maxInscribedRectAreaM2: summary.inscribedRect?.areaM2 ?? null,
        rectFillPct: summary.inscribedRect?.rectFillPct ?? null,
        elongation: summary.inscribedRect?.elongation ?? null,
        orientationDeg: summary.inscribedRect?.orientationDeg ?? null,
        existingFz: summary.existingFz,
        obstojecFzPct:
          summary.existingFz !== null ? summary.existingFz * 100 : null,
      },
      terrain: {
        elevM: summary.elevM,
        slopeDeg: summary.slopeDeg,
        aspect: summary.aspect,
      },
      utilities: (() => {
        const merged = new Map<
          | "road"
          | "water"
          | "wastewater"
          | "electricity"
          | "gas"
          | "district_heating"
          | "telecom",
          {
            parcelEid: string
            kind:
              | "road"
              | "water"
              | "wastewater"
              | "electricity"
              | "gas"
              | "district_heating"
              | "telecom"
            nearestDistanceM: number | null
            isUnderground: boolean
            operator: string | null
            opuscenost: false
          }
        >()
        for (const u of summary.utilities) {
          const mappedKind = mapUtilityKind(u.kind)
          if (!mappedKind) continue
          merged.set(mappedKind, {
            parcelEid: summary.eid,
            kind: mappedKind,
            nearestDistanceM: u.nearestDistanceM,
            isUnderground: mappedKind !== "road",
            operator: u.operator,
            opuscenost: false as const,
          })
        }
        for (const zu of extractZkgjiUtilityDistances(summary, zkgjiFeatures)) {
          const existing = merged.get(zu.kind)
          if (
            !existing ||
            existing.nearestDistanceM === null ||
            zu.nearestDistanceM < existing.nearestDistanceM
          ) {
            merged.set(zu.kind, {
              parcelEid: summary.eid,
              kind: zu.kind,
              nearestDistanceM: zu.nearestDistanceM,
              isUnderground: zu.kind !== "road",
              operator: existing?.operator ?? zu.operator,
              opuscenost: false as const,
            })
          }
        }

        return Array.from(merged.values())
      })(),
      nrpCode: summary.nrpSplit[0]?.code ?? null,
      nrpLabel: summary.nrpSplit[0]?.label ?? null,
      eupCode: deepOpn.eupCode,
      opnRules: deepOpn.opnRules,
      buildings: (summary.buildings ?? []).map((b) => ({
        stavbaEid: b.stavbaEid ?? `${summary.eid}:${b.stStavbe}`,
        stStavbe: b.stStavbe,
        registeredInKn: true,
        yearBuilt: b.yearBuilt,
        floors: b.floors,
        typeLabel: b.typeLabel,
        partsCount: b.partsCount ?? 0,
        footprintAreaM2: b.areaM2 ?? null,
        cadastreFootprintAreaM2: b.areaM2 ?? null,
      })),
      linkedParcels: summary.linkedParcels?.map((lp) => ({
        parcelNumber: lp.parcelNumber,
        areaOfficialM2: lp.areaOfficialM2,
        boundaryStatus: lp.boundaryStatus,
      })),
      cutoffStatus: cutoffMeta.status,
      filingHorizon: cutoffMeta.filingHorizon,
      arsoHazards: arso,
      urszrHazards: urszr,
      evrdHeritage: evrdMerged,
      roadCorridor: summary.regimes?.roadCorridor ?? null,
      zgsForestZone: summary.regimes?.zgsForestZone ?? fallbackForest,
      mkgpAgriClass: summary.regimes?.mkgpAgriClass ?? fallbackAgri,
      nrpBreakdown: summary.nrpSplit.map((n) => ({
        nrpCode: n.code,
        nrpLabel: n.label,
        eupCode: deepOpn.eupCode,
        sharePct: n.pct,
      })),
    },
  })
}

export async function buildAnalizaFromSummary(
  summary: GeoParcelFound,
  options?: {
    zkgjiFeatures?: { kind: string; coordsD96: [number, number][][] }[]
  }
): Promise<ElaborateV1> {
  const report = await buildParcelReportFromSummary(summary)
  if (
    options?.zkgjiFeatures &&
    options.zkgjiFeatures.length > 0 &&
    report.legacyReport.utilities.length === 0
  ) {
    const seen = new Set<string>()
    for (const feat of options.zkgjiFeatures) {
      if (seen.has(feat.kind)) continue
      seen.add(feat.kind)
      report.legacyReport.utilities.push({
        kind: feat.kind as ElaborateV1["utilities"][number]["kind"],
        nearestDistanceM: null,
        isUnderground: feat.kind !== "road",
        operator: null,
      })
    }
  }

  return report.legacyReport
}

export { getFreeParcelSummary }
