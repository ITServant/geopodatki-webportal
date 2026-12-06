import {
  buildElaborateV1,
  FeatureFlaggedUrszrAdapter,
  PartialHazardAdapter,
  type ElaborateV1,
} from "@itservant/mod-cadastre"
import { getAppDb } from "@repo/db"

import { getFreeParcelSummary } from "./geo-summary"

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
}): Promise<boolean> {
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

  const utilityKinds = new Set([
    "road",
    "water",
    "wastewater",
    "electricity",
    "gas",
    "telecom",
  ])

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
      maxInscribedRectWM: null,
      maxInscribedRectHM: null,
      maxInscribedRectAreaM2: null,
      rectFillPct: null,
      elongation: null,
      orientationDeg: null,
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
      .filter((u) => utilityKinds.has(u.kind))
      .map((u) => ({
        parcelEid: summary.eid,
        kind: u.kind as
          | "road"
          | "water"
          | "wastewater"
          | "electricity"
          | "gas"
          | "telecom",
        nearestDistanceM: u.nearestDistanceM,
        isUnderground: u.kind !== "road",
        operator: u.operator,
        opuscenost: false as const,
      })),
    nrpCode: summary.nrpSplit[0]?.code ?? null,
    nrpLabel: summary.nrpSplit[0]?.label ?? null,
    eupCode: null,
    opnRules: [],
    buildings: [],
    arsoHazards: arso,
    urszrHazards: urszr,
    evrdHeritage: [],
    roadCorridor: null,
  })
}

export { getFreeParcelSummary }
