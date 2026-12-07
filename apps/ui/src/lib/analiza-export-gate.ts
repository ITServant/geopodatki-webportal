import {
  buildElaborateV1,
  FeatureFlaggedUrszrAdapter,
  PartialHazardAdapter,
  type ElaborateV1,
} from "@itservant/mod-cadastre"
import { B2B_QUOTA_TIERS, type B2bQuotaSku } from "@itservant/mod-ops"
import { getAppDb } from "@repo/db"

import { getGeoPool } from "./geo-db"
import { getFreeParcelSummary } from "./geo-summary"
import { trackParcelInEntitlementCookie } from "./promo-entitlement"

export type GeoParcelFound = Extract<
  NonNullable<Awaited<ReturnType<typeof getFreeParcelSummary>>>,
  { kind: "found" }
>

interface DrizzleSessionClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function checkAnalizaEntitlement(input: {
  orderId: string | null
  parcelEid: string
  parcelKey?: string
  allowedSkus: readonly string[]
  entitlementCookie?: string | null
  sessionUserId?: string | null
}): Promise<{ unlocked: boolean; updatedPromoCookie?: string }> {
  if (input.parcelKey) {
    const promo = trackParcelInEntitlementCookie(
      input.entitlementCookie,
      input.parcelKey
    )
    if (promo.valid) {
      return {
        unlocked: true,
        updatedPromoCookie: promo.updatedCookieValue,
      }
    }
  } else {
    const promo = trackParcelInEntitlementCookie(
      input.entitlementCookie,
      input.parcelEid
    )
    if (promo.valid) {
      return {
        unlocked: true,
        updatedPromoCookie: promo.updatedCookieValue,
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
  if (!client) return { unlocked: false }

  if (input.orderId && UUID_RE.test(input.orderId)) {
    try {
      const res = await client.query(
        `SELECT o.order_id
         FROM ops.order_ext o
         JOIN pricing.price_version pv ON pv.id = o.price_version_id
         WHERE o.order_id = $1
           AND o.payment_state = 'paid'
           AND (
             o.parcel_eid = $2
             OR (
               o.parcel_eid IS NULL
               AND pv.sku NOT IN ('pdf_report', 'dxf_only', 'bundle_pdf_dxf')
             )
           )
           AND pv.sku = ANY($3::text[])
         LIMIT 1`,
        [input.orderId, input.parcelEid, [...input.allowedSkus]]
      )

      if (res.rows.length > 0) {
        return { unlocked: true }
      }
    } catch {
      // Fall through to subscription check
    }
  }

  if (input.sessionUserId) {
    try {
      const subRes = await client.query(
        `SELECT o.order_id, o.company_id, pv.sku
         FROM ops.order_ext o
         JOIN pricing.price_version pv ON pv.id = o.price_version_id
         WHERE o.user_id = $1
           AND o.payment_state = 'paid'
           AND pv.sku IN ('b2b_pro_monthly', 'b2b_pro_plus_monthly', 'b2b_studio_monthly', 'b2b_pro_prepaid_6m')
           AND o.created_at >= now() - interval '366 days'
         ORDER BY o.created_at DESC
         LIMIT 1`,
        [input.sessionUserId]
      )
      const sub = subRes.rows[0] as
        | undefined
        | { order_id: string; company_id: string | null; sku: string }
      if (sub) {
        const monthlyLimit =
          sub.sku === "b2b_pro_prepaid_6m"
            ? 60
            : (B2B_QUOTA_TIERS[sub.sku as B2bQuotaSku]?.monthlyReports ?? 0)
        if (monthlyLimit > 0 && sub.company_id) {
          const now = new Date()
          const ym = now.toISOString().slice(0, 7)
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
        } else if (monthlyLimit > 0) {
          return { unlocked: true }
        }
      }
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

async function getLegalizationCutoffMeta(): Promise<{
  status: CutoffStatus
  filingHorizon: string
}> {
  if (cutoffMetaCache && cutoffMetaCache.expiresAt > Date.now()) {
    return {
      status: cutoffMetaCache.status,
      filingHorizon: cutoffMetaCache.filingHorizon,
    }
  }

  const fallback = {
    status: "proposed" as const,
    filingHorizon: "2030-12-31",
  }

  const pool = getGeoPool()
  if (!pool) return fallback

  try {
    const res = await pool.query<{
      status: CutoffStatus
      filing_horizon: string | Date
    }>(
      `SELECT status, filing_horizon::text AS filing_horizon
       FROM cadastre_meta.legalization_cutoff
       WHERE id = 'gz1c_existence_2005'
       LIMIT 1`
    )
    const row = res.rows[0]
    if (!row) return fallback
    const status =
      row.status === "enacted" || row.status === "superseded"
        ? row.status
        : "proposed"
    const filingHorizon = String(row.filing_horizon ?? "2030-12-31").slice(
      0,
      10
    )
    cutoffMetaCache = {
      status,
      filingHorizon,
      expiresAt: Date.now() + 5 * 60 * 1000,
    }

    return { status, filingHorizon }
  } catch {
    return fallback
  }
}

export async function buildAnalizaFromSummary(
  summary: GeoParcelFound
): Promise<ElaborateV1> {
  const arsoAdapter = new PartialHazardAdapter()
  const urszrAdapter = new FeatureFlaggedUrszrAdapter({ enabled: false })
  const [arsoRaw, urszr, cutoffMeta] = await Promise.all([
    arsoAdapter.lookupByParcel(summary.eid),
    urszrAdapter.lookupByParcel(summary.eid),
    getLegalizationCutoffMeta(),
  ])

  const arso = {
    ...arsoRaw,
    waterProtectionVvo:
      summary.regimes?.waterProtectionVvo ?? arsoRaw.waterProtectionVvo,
    floodHazard: summary.regimes?.floodHazard ?? arsoRaw.floodHazard,
    natura2000: summary.regimes?.natura2000 || arsoRaw.natura2000,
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

  return buildElaborateV1({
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
    utilities: summary.utilities
      .map((u) => {
        const mappedKind = mapUtilityKind(u.kind)
        if (!mappedKind) return null

        return {
          parcelEid: summary.eid,
          kind: mappedKind,
          nearestDistanceM: u.nearestDistanceM,
          isUnderground: mappedKind !== "road",
          operator: u.operator,
          opuscenost: false as const,
        }
      })
      .filter((item): item is NonNullable<typeof item> => item !== null),
    nrpCode: summary.nrpSplit[0]?.code ?? null,
    nrpLabel: summary.nrpSplit[0]?.label ?? null,
    eupCode: null,
    opnRules: [],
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
    })),
    cutoffStatus: cutoffMeta.status,
    filingHorizon: cutoffMeta.filingHorizon,
    arsoHazards: arso,
    urszrHazards: urszr,
    evrdHeritage: summary.regimes?.evrdHeritage ?? [],
    roadCorridor: summary.regimes?.roadCorridor ?? null,
    zgsForestZone: summary.regimes?.zgsForestZone ?? fallbackForest,
    mkgpAgriClass: summary.regimes?.mkgpAgriClass ?? fallbackAgri,
  })
}

export { getFreeParcelSummary }
