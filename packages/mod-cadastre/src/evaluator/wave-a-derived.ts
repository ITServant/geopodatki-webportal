import type {
  ElaborateBuildingInput,
  ElaborateOpnRuleInput,
  ElaborateV1Input,
} from "./build-elaborate-v1.js"
import type { GeoSqlClient } from "../adapters/geohub-drsv-client.js"
import type { ParcelReportV1 } from "../contracts/parcel-report-v1.js"
import { solveRotatedMaxInscribedRect } from "../geometry/inscribed-rect.js"

export const WAVE_A_ALGO_VERSION = "wave_a_v1"
export const DEFAULT_INFORMATIVNI_ODMIK_M = 4

/**
 * 24 priority municipalities with elevated radon risk (UVPS / ARSO statutory list).
 */
const HIGH_RADON_MUNICIPALITIES = new Set([
  "cerknica",
  "crnomelj",
  "divaca",
  "dobrepolje",
  "dolenjske toplice",
  "hrpelje-kozina",
  "idrija",
  "ig",
  "ivancna gorica",
  "kocevje",
  "komen",
  "loska dolina",
  "loski potok",
  "metlika",
  "miren-kostanjevica",
  "pivka",
  "postojna",
  "ribnica",
  "semic",
  "sezana",
  "sodrazica",
  "skofljica",
  "velike lasce",
  "zuzemberk",
])

/**
 * 27 secondary priority municipalities (UVPS / ARSO monitoring list).
 */
const MODERATE_RADON_MUNICIPALITIES = new Set([
  "ajdovscina",
  "bloke",
  "borovnica",
  "brezovica",
  "cerkno",
  "dobrova-polhov gradec",
  "domzale",
  "grosuplje",
  "horjul",
  "ilirska bistrica",
  "kamnik",
  "kanal ob soci",
  "kostel",
  "krsko",
  "ljubljana",
  "logatec",
  "medvode",
  "menges",
  "mirna pec",
  "nova gorica",
  "novo mesto",
  "osilnica",
  "sempeter-vrtojba",
  "skofja loka",
  "trebnje",
  "vrhnika",
  "zirovnica",
])

function normalizeMunicipalityName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replaceAll("č", "c")
    .replaceAll("š", "s")
    .replaceAll("ž", "z")
    .replace(/^(mestna\s+)?obcina\s+/i, "")
    .replaceAll(/\s+/g, " ")
}

export function classifyRadonZone(
  municipality: string
): "high" | "moderate" | "low" {
  const norm = normalizeMunicipalityName(municipality)
  if (!norm) return "low"
  if (HIGH_RADON_MUNICIPALITIES.has(norm)) return "high"
  if (MODERATE_RADON_MUNICIPALITIES.has(norm)) return "moderate"

  return "low"
}

function parseNumericRuleValue(raw: string | undefined | null): number | null {
  if (!raw) return null
  const normalized = raw
    .replace(",", ".")
    .replaceAll(/[^0-9.]/g, " ")
    .trim()
  const [firstToken] = normalized.split(/\s+/, 1)
  if (!firstToken) return null
  const val = Number(firstToken)

  return Number.isFinite(val) ? val : null
}

function isTrustedRule(rule: ElaborateOpnRuleInput): boolean {
  return rule.confidence === "verbatim" || rule.confidence === "curated"
}

export function computeFzHeadroomM2(
  areaM2: number,
  buildings: readonly ElaborateBuildingInput[],
  opnRules: readonly ElaborateOpnRuleInput[]
): number | null {
  if (areaM2 <= 0) return null
  const fzRule = opnRules.find(
    (r) => isTrustedRule(r) && /\bfz\b|faktor\s+zazidanosti/i.test(r.parameter)
  )
  const maxFz = parseNumericRuleValue(fzRule?.value)
  if (maxFz === null || maxFz <= 0 || maxFz > 1) return null

  const existingFootprintM2 = buildings.reduce(
    (sum, b) => sum + (b.footprintAreaM2 ?? 0),
    0
  )

  return Number(Math.max(0, maxFz * areaM2 - existingFootprintM2).toFixed(2))
}

export function computeMaxBtpM2(
  areaM2: number,
  opnRules: readonly ElaborateOpnRuleInput[]
): number | null {
  if (areaM2 <= 0) return null
  const fiRule = opnRules.find(
    (r) => isTrustedRule(r) && /\bfi\b|faktor\s+izrabe/i.test(r.parameter)
  )
  const maxFi = parseNumericRuleValue(fiRule?.value)
  if (maxFi !== null && maxFi > 0) {
    return Number((maxFi * areaM2).toFixed(2))
  }

  const fzRule = opnRules.find(
    (r) => isTrustedRule(r) && /\bfz\b|faktor\s+zazidanosti/i.test(r.parameter)
  )
  const floorsRule = opnRules.find(
    (r) => isTrustedRule(r) && /etažnost|etaznost|floors/i.test(r.parameter)
  )
  const maxFz = parseNumericRuleValue(fzRule?.value)
  const maxFloors = parseNumericRuleValue(floorsRule?.value)
  if (maxFz !== null && maxFz > 0 && maxFloors !== null && maxFloors > 0) {
    return Number((maxFz * maxFloors * areaM2).toFixed(2))
  }

  return null
}

export function resolveSetbackM(opnRules: readonly ElaborateOpnRuleInput[]): {
  setbackM: number
  isInformative: boolean
} {
  const setbackRule = opnRules.find(
    (r) => isTrustedRule(r) && /odmik|setback/i.test(r.parameter)
  )
  const parsed = parseNumericRuleValue(setbackRule?.value)
  if (parsed !== null && parsed > 0 && parsed <= 30) {
    return { setbackM: parsed, isInformative: false }
  }

  return { setbackM: DEFAULT_INFORMATIVNI_ODMIK_M, isInformative: true }
}

/**
 * Computes an inward-offset polygon ring in EPSG:3794 (meters) by shifting each
 * edge inward by `setbackM` and intersecting adjacent offset lines.
 */
export function insetPolygonRingD96(
  ring: readonly [number, number][],
  setbackM: number
): [number, number][] {
  const clean =
    ring.length > 2 &&
    ring[0]![0] === ring.at(-1)![0] &&
    ring[0]![1] === ring.at(-1)![1]
      ? ring.slice(0, -1)
      : [...ring]

  if (clean.length < 3 || setbackM <= 0) return [...clean]

  let signedArea2 = 0
  for (let i = 0; i < clean.length; i++) {
    const [x1, y1] = clean[i]!
    const [x2, y2] = clean[(i + 1) % clean.length]!
    signedArea2 += x1 * y2 - x2 * y1
  }
  const ccw = signedArea2 >= 0

  const offsetEdges: {
    p1: [number, number]
    p2: [number, number]
  }[] = []

  for (let i = 0; i < clean.length; i++) {
    const [x1, y1] = clean[i]!
    const [x2, y2] = clean[(i + 1) % clean.length]!
    const dx = x2 - x1
    const dy = y2 - y1
    const len = Math.hypot(dx, dy)
    if (len < 1e-6) continue
    // Inward normal: for CCW, left normal (-dy, dx)/len; for CW, right normal (dy, -dx)/len
    const nx = (ccw ? -dy : dy) / len
    const ny = (ccw ? dx : -dx) / len
    offsetEdges.push({
      p1: [x1 + nx * setbackM, y1 + ny * setbackM],
      p2: [x2 + nx * setbackM, y2 + ny * setbackM],
    })
  }

  if (offsetEdges.length < 3) return []

  const result: [number, number][] = []
  for (let i = 0; i < offsetEdges.length; i++) {
    const e1 = offsetEdges[i]!
    const e2 = offsetEdges[(i + 1) % offsetEdges.length]!
    const a1 = e1.p2[1] - e1.p1[1]
    const b1 = e1.p1[0] - e1.p2[0]
    const c1 = a1 * e1.p1[0] + b1 * e1.p1[1]

    const a2 = e2.p2[1] - e2.p1[1]
    const b2 = e2.p1[0] - e2.p2[0]
    const c2 = a2 * e2.p1[0] + b2 * e2.p1[1]

    const det = a1 * b2 - a2 * b1
    if (Math.abs(det) < 1e-6) {
      result.push(e1.p2)
    } else {
      result.push([(b2 * c1 - b1 * c2) / det, (a1 * c2 - a2 * c1) / det])
    }
  }

  // Verify the inset ring did not invert
  let insetSignedArea2 = 0
  for (let i = 0; i < result.length; i++) {
    const [x1, y1] = result[i]!
    const [x2, y2] = result[(i + 1) % result.length]!
    insetSignedArea2 += x1 * y2 - x2 * y1
  }
  if (
    Math.abs(insetSignedArea2) < 1 ||
    (signedArea2 > 0 && insetSignedArea2 <= 0) ||
    (signedArea2 < 0 && insetSignedArea2 >= 0)
  ) {
    return []
  }

  return result
}

export function computeShapeCompactness(
  areaM2: number,
  ringD96?: readonly [number, number][]
): number | null {
  if (areaM2 <= 0 || !ringD96 || ringD96.length < 3) return null
  let perimeterM = 0
  for (let i = 0; i < ringD96.length; i++) {
    const [x1, y1] = ringD96[i]!
    const [x2, y2] = ringD96[(i + 1) % ringD96.length]!
    perimeterM += Math.hypot(x2 - x1, y2 - y1)
  }
  if (perimeterM <= 0) return null
  const q = (4 * Math.PI * areaM2) / (perimeterM * perimeterM)

  return Number(Math.min(1, Math.max(0, q)).toFixed(4))
}

export interface WaveADerivedInput {
  elaborateInput: ElaborateV1Input
  parcelRingD96?: readonly [number, number][]
  roadSharedBoundaryM?: number | null
  isCornerParcel?: boolean | null
  linkedParcelEids?: readonly string[]
  neighborhood150m?: null | {
    buildingCount?: number | null
    medianFootprintM2?: number | null
    medianFloors?: number | null
    nrpMix?: Record<string, number>
  }
}

export type WaveADerivedMetrics = NonNullable<ParcelReportV1["derivedMetrics"]>

export function computeWaveADerivedMetrics(
  input: WaveADerivedInput
): WaveADerivedMetrics {
  const { elaborateInput } = input
  const areaM2 =
    elaborateInput[
      elaborateInput.areaGeomM2 > 0 ? "areaGeomM2" : "areaOfficialM2"
    ]

  const fzHeadroomM2 = computeFzHeadroomM2(
    areaM2,
    elaborateInput.buildings,
    elaborateInput.opnRules
  )
  const maxBtpM2 = computeMaxBtpM2(areaM2, elaborateInput.opnRules)

  const { setbackM, isInformative } = resolveSetbackM(elaborateInput.opnRules)
  let buildableEnvelopeWM: number | null =
    elaborateInput.geometry.maxInscribedRectWM
  let buildableEnvelopeHM: number | null =
    elaborateInput.geometry.maxInscribedRectHM
  let buildableEnvelopeAreaM2: number | null =
    elaborateInput.geometry.maxInscribedRectAreaM2

  if (input.parcelRingD96 && input.parcelRingD96.length >= 3) {
    const insetRing = insetPolygonRingD96(input.parcelRingD96, setbackM)
    if (insetRing.length >= 3) {
      const lir = solveRotatedMaxInscribedRect(insetRing)
      if (lir) {
        buildableEnvelopeWM = lir.widthM
        buildableEnvelopeHM = lir.heightM
        buildableEnvelopeAreaM2 = lir.areaM2
      } else {
        buildableEnvelopeWM = 0
        buildableEnvelopeHM = 0
        buildableEnvelopeAreaM2 = 0
      }
    } else {
      buildableEnvelopeWM = 0
      buildableEnvelopeHM = 0
      buildableEnvelopeAreaM2 = 0
    }
  }

  const roadUtility = elaborateInput.utilities.find(
    (u) => u.kind === "road" && !u.opuscenost
  )
  const roadFrontageM =
    input.roadSharedBoundaryM ??
    (roadUtility?.nearestDistanceM === 0 ? 0 : null)
  const hasZkgjiRoadProximity =
    Boolean(roadUtility) &&
    !roadUtility!.opuscenost &&
    roadUtility!.nearestDistanceM !== null &&
    roadUtility!.nearestDistanceM <= 50
  const landlockedRisk =
    !(input.roadSharedBoundaryM && input.roadSharedBoundaryM > 0) &&
    !hasZkgjiRoadProximity

  const shapeCompactness = computeShapeCompactness(areaM2, input.parcelRingD96)
  const radonZone = classifyRadonZone(elaborateInput.municipality)

  // Deterministic 0–100% completeness across 7 canonical layers
  const layerChecks = [
    elaborateInput.areaOfficialM2 > 0, // GURS KN
    elaborateInput.buildings.length > 0, // STAVBE
    Boolean(elaborateInput.nrpCode), // NRP
    Boolean(elaborateInput.eupCode) && elaborateInput.opnRules.length > 0, // OPN EUP
    elaborateInput.dofArchiveEnabled, // DOF
    elaborateInput.arsoHazards.hazardsCompleteness === "complete", // DRSV / ARSO
    elaborateInput.utilities.some((u) => u.nearestDistanceM !== null), // KGI
  ]
  const dataCompletenessPct = Math.round(
    (layerChecks.filter(Boolean).length / layerChecks.length) * 100
  )

  const linkedEids = (input.linkedParcelEids ?? []).filter(
    (e) => e && e !== elaborateInput.eid
  )

  return {
    fzHeadroomM2,
    maxBtpM2,
    buildableEnvelopeWM,
    buildableEnvelopeHM,
    buildableEnvelopeAreaM2,
    setbackAppliedM: setbackM,
    setbackIsInformative: isInformative,
    roadFrontageM,
    isCornerParcel: input.isCornerParcel ?? null,
    landlockedRisk,
    shapeCompactness,
    radonZone,
    dataCompletenessPct,
    neighborhood150m:
      input.neighborhood150m &&
      typeof input.neighborhood150m.buildingCount === "number"
        ? {
            buildingCount: input.neighborhood150m.buildingCount,
            medianFootprintM2: input.neighborhood150m.medianFootprintM2 ?? null,
            medianFloors: input.neighborhood150m.medianFloors ?? null,
            nrpMix: input.neighborhood150m.nrpMix ?? {},
          }
        : null,
    multiParcelBuilding: linkedEids.length > 0,
    linkedParcelEids: linkedEids,
  }
}

export async function getOrComputeWaveADerivedMetrics(
  eid: string,
  input: WaveADerivedInput,
  sql?: GeoSqlClient
): Promise<WaveADerivedMetrics> {
  if (!sql) {
    return computeWaveADerivedMetrics(input)
  }

  const snapshotId = input.elaborateInput.snapshotId || "active"

  const cached = await sql.query<{
    fz_headroom_m2: number | null
    max_btp_m2: number | null
    buildable_envelope_w_m: number | null
    buildable_envelope_h_m: number | null
    buildable_envelope_area_m2: number | null
    setback_applied_m: number | null
    road_frontage_m: number | null
    is_corner_parcel: boolean | null
    landlocked_risk: boolean | null
    shape_compactness: number | null
    radon_zone: string | null
    data_completeness_pct: number | null
    neighborhood_150m_json: WaveADerivedMetrics["neighborhood150m"]
    multi_parcel_building: boolean
    linked_parcel_eids: string[]
  }>(
    `SELECT
       fz_headroom_m2, max_btp_m2,
       buildable_envelope_w_m, buildable_envelope_h_m, buildable_envelope_area_m2,
       setback_applied_m, road_frontage_m, is_corner_parcel, landlocked_risk,
       shape_compactness, radon_zone, data_completeness_pct,
       neighborhood_150m_json, multi_parcel_building, linked_parcel_eids
     FROM cadastre.parcel_derived_metrics
     WHERE parcel_eid = $1 AND algo_version = $2 AND snapshot_id = $3
     LIMIT 1`,
    [eid, WAVE_A_ALGO_VERSION, snapshotId]
  )

  const row = cached.rows[0]
  const hasNearbyRoadUtility = input.elaborateInput.utilities.some(
    (u) =>
      u.kind === "road" &&
      !u.opuscenost &&
      (u.nearestDistanceM ?? Infinity) <= 15
  )
  const isStaleLandlocked =
    row?.landlocked_risk === true && hasNearbyRoadUtility
  if (row && !isStaleLandlocked) {
    const { isInformative } = resolveSetbackM(input.elaborateInput.opnRules)

    return {
      fzHeadroomM2:
        row.fz_headroom_m2 === null ? null : Number(row.fz_headroom_m2),
      maxBtpM2: row.max_btp_m2 === null ? null : Number(row.max_btp_m2),
      buildableEnvelopeWM:
        row.buildable_envelope_w_m === null
          ? null
          : Number(row.buildable_envelope_w_m),
      buildableEnvelopeHM:
        row.buildable_envelope_h_m === null
          ? null
          : Number(row.buildable_envelope_h_m),
      buildableEnvelopeAreaM2:
        row.buildable_envelope_area_m2 === null
          ? null
          : Number(row.buildable_envelope_area_m2),
      setbackAppliedM:
        row.setback_applied_m === null ? null : Number(row.setback_applied_m),
      setbackIsInformative: isInformative,
      roadFrontageM:
        row.road_frontage_m === null ? null : Number(row.road_frontage_m),
      isCornerParcel: row.is_corner_parcel,
      landlockedRisk: row.landlocked_risk,
      shapeCompactness:
        row.shape_compactness === null ? null : Number(row.shape_compactness),
      radonZone: row.radon_zone,
      dataCompletenessPct:
        row.data_completeness_pct === null
          ? null
          : Number(row.data_completeness_pct),
      neighborhood150m:
        row.neighborhood_150m_json &&
        typeof row.neighborhood_150m_json === "object" &&
        typeof row.neighborhood_150m_json.buildingCount === "number"
          ? row.neighborhood_150m_json
          : null,
      multiParcelBuilding: Boolean(row.multi_parcel_building),
      linkedParcelEids: Array.isArray(row.linked_parcel_eids)
        ? row.linked_parcel_eids
        : [],
    }
  }

  let neighborhood150m = input.neighborhood150m ?? null
  let linkedParcelEids = [...(input.linkedParcelEids ?? [])]

  try {
    if (!neighborhood150m) {
      const nbRes = await sql.query<{
        building_count: number
        median_footprint_m2: number | null
        median_floors: number | null
      }>(
        `SELECT
           COUNT(*)::int AS building_count,
           PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY ST_Area(s.geom))::numeric(10,2) AS median_footprint_m2,
           PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY s.stevilo_etaz)::numeric(6,1) AS median_floors
         FROM cadastre.parcels p
         JOIN cadastre.buildings s ON ST_DWithin(p.geom, s.geom, 150)
         WHERE p.eid = $1`,
        [eid]
      )
      const nb = nbRes.rows[0]
      if (nb) {
        neighborhood150m = {
          buildingCount: Number(nb.building_count ?? 0),
          medianFootprintM2:
            nb.median_footprint_m2 === null
              ? null
              : Number(nb.median_footprint_m2),
          medianFloors:
            nb.median_floors === null ? null : Number(nb.median_floors),
          nrpMix: {},
        }
      }
    }

    if (linkedParcelEids.length === 0) {
      const linkRes = await sql.query<{ parcel_eid: string }>(
        `SELECT DISTINCT sp2.parcel_eid
         FROM cadastre.building_parcels sp1
         JOIN cadastre.building_parcels sp2 ON sp1.building_eid = sp2.building_eid
         WHERE sp1.parcel_eid = $1 AND sp2.parcel_eid <> $1`,
        [eid]
      )
      linkedParcelEids = linkRes.rows.map((r) => r.parcel_eid)
    }
  } catch {
    // Non-fatal: fallback to input values when optional spatial tables are unavailable
  }

  const computed = computeWaveADerivedMetrics({
    ...input,
    neighborhood150m,
    linkedParcelEids,
  })

  try {
    await sql.query(
      `INSERT INTO cadastre.parcel_derived_metrics (
         parcel_eid, algo_version, snapshot_id,
         fz_headroom_m2, max_btp_m2,
         buildable_envelope_w_m, buildable_envelope_h_m, buildable_envelope_area_m2,
         setback_applied_m, road_frontage_m, is_corner_parcel, landlocked_risk,
         shape_compactness, radon_zone, data_completeness_pct,
         neighborhood_150m_json, multi_parcel_building, linked_parcel_eids
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,$17,$18::jsonb)
       ON CONFLICT (parcel_eid, algo_version, snapshot_id) DO NOTHING`,
      [
        eid,
        WAVE_A_ALGO_VERSION,
        snapshotId,
        computed.fzHeadroomM2,
        computed.maxBtpM2,
        computed.buildableEnvelopeWM,
        computed.buildableEnvelopeHM,
        computed.buildableEnvelopeAreaM2,
        computed.setbackAppliedM,
        computed.roadFrontageM,
        computed.isCornerParcel,
        computed.landlockedRisk,
        computed.shapeCompactness,
        computed.radonZone,
        computed.dataCompletenessPct,
        JSON.stringify(computed.neighborhood150m ?? {}),
        computed.multiParcelBuilding,
        JSON.stringify(computed.linkedParcelEids),
      ]
    )
  } catch {
    // Non-fatal if cache table is read-only or not yet migrated in unit tests
  }

  return computed
}
