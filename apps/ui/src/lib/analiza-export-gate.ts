import {
  buildElaborateV1,
  FeatureFlaggedUrszrAdapter,
  PartialHazardAdapter,
  type ElaborateV1,
} from "@itservant/mod-cadastre"
import { getAppDb } from "@repo/db"

import { getFreeParcelSummary } from "./geo-summary"
import { verifyEntitlementCookieValue } from "./promo-entitlement"

export type GeoParcelFound = Extract<
  NonNullable<Awaited<ReturnType<typeof getFreeParcelSummary>>>,
  { kind: "found" }
>

interface DrizzleSessionClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function verifyPaidParcelEntitlement(input: {
  orderId: string | null
  parcelEid: string
  allowedSkus: readonly string[]
  entitlementCookie?: string | null
}): Promise<boolean> {
  if (verifyEntitlementCookieValue(input.entitlementCookie).valid) {
    return true
  }

  const conn = process.env.DATABASE_URL_APP?.trim()
  if (!conn || !input.orderId || !UUID_RE.test(input.orderId)) {
    return false
  }

  const db = getAppDb(conn) as unknown as {
    $client?: DrizzleSessionClient
    session?: { client?: DrizzleSessionClient }
  }
  const client = db.$client ?? db.session?.client
  if (!client) return false

  try {
    const res = await client.query(
      `SELECT o.order_id
       FROM ops.order_ext o
       JOIN pricing.price_version pv ON pv.id = o.price_version_id
       WHERE o.order_id = $1
         AND o.payment_state = 'paid'
         AND (o.parcel_eid IS NULL OR o.parcel_eid = $2)
         AND pv.sku = ANY($3::text[])
       LIMIT 1`,
      [input.orderId, input.parcelEid, [...input.allowedSkus]]
    )

    return res.rows.length > 0
  } catch {
    return false
  }
}

export async function buildAnalizaFromSummary(
  summary: GeoParcelFound
): Promise<ElaborateV1> {
  const arsoAdapter = new PartialHazardAdapter()
  const urszrAdapter = new FeatureFlaggedUrszrAdapter({ enabled: false })
  const [arso, urszr] = await Promise.all([
    arsoAdapter.lookupByParcel(summary.eid),
    urszrAdapter.lookupByParcel(summary.eid),
  ])

  const mapUtilityKind = (
    raw: string
  ):
    | "road"
    | "water"
    | "wastewater"
    | "electricity"
    | "gas"
    | "telecom"
    | null => {
    const l = raw.toLowerCase()
    if (l.includes("cest") || l === "road") return "road"
    if (l.includes("vod") || l === "water") return "water"
    if (l.includes("kanal") || l === "wastewater") return "wastewater"
    if (l.includes("elektr") || l === "electricity") return "electricity"
    if (l.includes("plin") || l === "gas") return "gas"
    if (l.includes("telekom") || l === "telecom") return "telecom"

    return null
  }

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
      stavbaEid: `${summary.eid}:${b.stStavbe}`,
      stStavbe: b.stStavbe,
      registeredInKn: true,
      yearBuilt: b.yearBuilt,
      floors: b.floors,
      partsCount: b.partsCount ?? 1,
      footprintAreaM2: b.areaM2 ?? 0,
      cadastreFootprintAreaM2: b.areaM2 ?? 0,
    })),
    arsoHazards: arso,
    urszrHazards: urszr,
    evrdHeritage: [],
    roadCorridor: null,
  })
}

export { getFreeParcelSummary }
