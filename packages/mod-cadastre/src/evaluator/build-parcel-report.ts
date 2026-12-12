import {
  buildElaborateV1,
  type ElaborateV1Input,
} from "./build-elaborate-v1.js"
import {
  computeLegalRulesSha256,
  DEFAULT_LEGALIZATION_REGIMES,
  evaluateBuildingAgainstRegimes,
  type LegalizationRegimeRule,
} from "./legalization-regime-engine.js"
import {
  computeWaveADerivedMetrics,
  getOrComputeWaveADerivedMetrics,
} from "./wave-a-derived.js"
import type { GeoSqlClient } from "../adapters/geohub-drsv-client.js"
import {
  ParcelReportV1Schema,
  type ParcelReportHazardClass,
  type ParcelReportUtility,
  type ParcelReportV1,
} from "../contracts/parcel-report-v1.js"
import { formatFZ, formatParcelNo } from "../format/slovenian.js"

export const PARCEL_REPORT_ALGO_VERSION = "s43.0"

const ALL_UTILITY_KINDS = [
  "road",
  "water",
  "wastewater",
  "electricity",
  "gas",
  "telecom",
] as const

const RAW_HAZARD_CODE_LABELS_SL: Record<string, string> = {
  NUV1: "Zelo majhna verjetnost pojava",
  NUV2: "Majhna verjetnost pojava",
  NUV3: "Srednja verjetnost pojava",
  NUV4: "Visoka verjetnost pojava",
  HQ10: "Pogosta poplavna nevarnost (Q10)",
  HQ100: "Srednja poplavna nevarnost (Q100)",
  HQ500: "Redka poplavna nevarnost (Q500)",
}

export interface RawHazardPolygonInput {
  domain: ParcelReportHazardClass["domain"]
  rawCode?: string | null
  labelSl: string
  intersectAreaM2?: number | null
  intersectSharePct?: number | null
}

export interface BuildParcelReportDataInput extends ElaborateV1Input {
  regimes?: readonly LegalizationRegimeRule[]
  rawHazards?: readonly RawHazardPolygonInput[]
  derivedMetrics?: ParcelReportV1["derivedMetrics"]
  nrpBreakdown?: ParcelReportV1["nrpBreakdown"]
  parcelRingD96?: readonly [number, number][]
  roadSharedBoundaryM?: number | null
  isCornerParcel?: boolean | null
  linkedParcelEids?: readonly string[]
  neighborhood150m?: NonNullable<
    ParcelReportV1["derivedMetrics"]
  >["neighborhood150m"]
}

export function normalizeHazardClassLabel(
  rawCode: string | null | undefined,
  fallbackLabelSl: string
): string {
  const code = rawCode?.trim().toUpperCase()
  if (code && Object.hasOwn(RAW_HAZARD_CODE_LABELS_SL, code)) {
    return RAW_HAZARD_CODE_LABELS_SL[code]!
  }
  const stripped = fallbackLabelSl.replaceAll(/\bNUV[1-4]\b/gi, "").trim()

  return stripped || "Zaznano območje nevarnosti"
}

export function deduplicateAndGroupHazards(
  rawHazards: readonly RawHazardPolygonInput[]
): ParcelReportHazardClass[] {
  const grouped = new Map<string, ParcelReportHazardClass>()

  for (const item of rawHazards) {
    const probabilityClass = normalizeHazardClassLabel(
      item.rawCode,
      item.labelSl
    )
    const key = `${item.domain}::${probabilityClass}`
    const existing = grouped.get(key)
    const area = item.intersectAreaM2 ?? null
    const share = item.intersectSharePct ?? null

    if (!existing) {
      grouped.set(key, {
        domain: item.domain,
        probabilityClass,
        labelSl: probabilityClass,
        intersectAreaM2: area,
        intersectSharePct: share,
        polygonCount: 1,
      })
    } else {
      existing.polygonCount += 1
      if (area !== null) {
        existing.intersectAreaM2 = Number(
          ((existing.intersectAreaM2 ?? 0) + area).toFixed(2)
        )
      }
      if (share !== null) {
        existing.intersectSharePct = Number(
          Math.min(100, (existing.intersectSharePct ?? 0) + share).toFixed(2)
        )
      }
    }
  }

  return Array.from(grouped.values())
}

export function buildCanonicalUtilityProfile(
  utilities: ElaborateV1Input["utilities"]
): ParcelReportUtility[] {
  const byKind = new Map<string, ParcelReportUtility>()

  for (const u of utilities) {
    if (u.opuscenost) continue
    if (
      u.kind !== "road" &&
      u.kind !== "water" &&
      u.kind !== "wastewater" &&
      u.kind !== "electricity" &&
      u.kind !== "gas" &&
      u.kind !== "telecom"
    ) {
      continue
    }
    const prev = byKind.get(u.kind)
    const dist = u.nearestDistanceM
    if (
      !prev ||
      (dist !== null &&
        (prev.nearestDistanceM === null || dist < prev.nearestDistanceM))
    ) {
      byKind.set(u.kind, {
        kind: u.kind,
        nearestDistanceM: dist,
        sharedBoundaryM:
          "sharedBoundaryM" in u && typeof u.sharedBoundaryM === "number"
            ? u.sharedBoundaryM
            : dist === 0
              ? 0
              : null,
        intersects: dist === 0,
        isUnderground: u.isUnderground,
        operator: u.operator,
        opuscenost: false,
      })
    }
  }

  return ALL_UTILITY_KINDS.map(
    (kind) =>
      byKind.get(kind) ?? {
        kind,
        nearestDistanceM: null,
        sharedBoundaryM: null,
        intersects: false,
        isUnderground: null,
        operator: null,
        opuscenost: false,
      }
  )
}

export function buildParcelReportFromData(
  input: BuildParcelReportDataInput
): ParcelReportV1 {
  const elaborate = buildElaborateV1(input)
  const regimes = input.regimes ?? DEFAULT_LEGALIZATION_REGIMES
  const { shortHash } = computeLegalRulesSha256(regimes)

  const availableEvidenceCount =
    elaborate.legalizationReadiness.evidence.filter((e) => e.available).length
  const extensionSuspected = elaborate.buildings.some(
    (b) => b.extensionSuspected
  )

  const buildingMatrix = input.buildings.map((b) =>
    evaluateBuildingAgainstRegimes(b, regimes, {
      evidenceClass: elaborate.legalizationReadiness.evidenceClass,
      availableEvidenceCount,
      extensionSuspected,
    })
  )

  const unreviewedProposed = regimes.some(
    (r) => r.status === "proposed" && (!r.reviewedBy || !r.reviewedAt)
  )
  const unreviewedAny = regimes.some(
    (r) => r.status !== "repealed" && (!r.reviewedBy || !r.reviewedAt)
  )
  const unreviewedRegimeBadgeSl = unreviewedProposed
    ? "Nepreverjeno pravilo — predlog v obravnavi"
    : unreviewedAny
      ? "Nepreverjeno pravilo"
      : null

  const reviewedDates = regimes
    .map((r) => r.reviewedAt)
    .filter((d): d is string => Boolean(d))
    .sort((a, b) => a.localeCompare(b))
  const legalVerifiedAt = reviewedDates.at(-1) ?? null

  const rawHazards: RawHazardPolygonInput[] = [...(input.rawHazards ?? [])]
  if (rawHazards.length === 0) {
    if (input.arsoHazards.floodHazard) {
      rawHazards.push({
        domain: "flood",
        rawCode: input.arsoHazards.floodHazard,
        labelSl: input.arsoHazards.floodHazard,
      })
    }
    if (input.arsoHazards.landslideRisk) {
      rawHazards.push({
        domain: "landslide",
        rawCode: input.arsoHazards.landslideRisk,
        labelSl: input.arsoHazards.landslideRisk,
      })
    }
    if (input.arsoHazards.waterProtectionVvo) {
      rawHazards.push({
        domain: "water_protection",
        rawCode: input.arsoHazards.waterProtectionVvo,
        labelSl: input.arsoHazards.waterProtectionVvo,
      })
    }
    if (input.arsoHazards.natura2000) {
      rawHazards.push({
        domain: "nature",
        labelSl: "Natura 2000",
      })
    }
    for (const h of input.evrdHeritage) {
      rawHazards.push({
        domain: "heritage",
        labelSl: h,
      })
    }
  }

  const nrpBreakdown =
    input.nrpBreakdown ??
    (elaborate.zoning.nrpCode
      ? [
          {
            nrpCode: elaborate.zoning.nrpCode,
            nrpLabel: elaborate.zoning.nrpLabel ?? elaborate.zoning.nrpCode,
            eupCode: elaborate.zoning.eupCode,
            sharePct: 100,
          },
        ]
      : [])

  return ParcelReportV1Schema.parse({
    schemaVersion: "1.0",
    generatedAt: elaborate.generatedAt,
    snapshotId: elaborate.snapshotId,
    crs: "EPSG:3794",
    eid: elaborate.parcel.eid,
    parcelLabel: formatParcelNo(
      elaborate.parcel.koName,
      elaborate.parcel.koId,
      elaborate.parcel.parcelNumber
    ),
    koId: elaborate.parcel.koId,
    koName: elaborate.parcel.koName,
    parcelNumber: elaborate.parcel.parcelNumber,
    municipality: elaborate.parcel.municipality,
    areaOfficialM2: elaborate.parcel.areaOfficialM2,
    areaGeomM2: elaborate.parcel.areaGeomM2,
    areaDeltaPct: elaborate.parcel.areaDeltaPct,
    boundaryStatus: elaborate.parcel.boundaryStatus,
    existingFz: elaborate.geometry.existingFz,
    existingFzFormatted: formatFZ(elaborate.geometry.existingFz),
    eupCode: elaborate.zoning.eupCode,
    nrpBreakdown,
    utilityDistances: buildCanonicalUtilityProfile(input.utilities),
    hazardClasses: deduplicateAndGroupHazards(rawHazards),
    legalizationEvidenceClass: elaborate.legalizationReadiness.evidenceClass,
    legalizationStatus: elaborate.legalizationReadiness.existenceTest2005,
    legalRulesHash: shortHash,
    legalVerifiedAt,
    unreviewedRegimeBadgeSl,
    buildingMatrix,
    derivedMetrics:
      input.derivedMetrics ??
      computeWaveADerivedMetrics({
        elaborateInput: input,
        parcelRingD96: input.parcelRingD96,
        roadSharedBoundaryM: input.roadSharedBoundaryM,
        isCornerParcel: input.isCornerParcel,
        linkedParcelEids: input.linkedParcelEids,
        neighborhood150m: input.neighborhood150m,
      }),
    legacyReport: elaborate,
  })
}

export interface BuildParcelReportOptions {
  sql?: GeoSqlClient
  mergedEids?: string[]
  data?: BuildParcelReportDataInput
  algoVersion?: string
}

/**
 * Single canonical ParcelReportV1 pipeline entrypoint (ADR-0008).
 * Reads from `cadastre.parcel_report_cache` when `sql` is provided and populates
 * the cache on miss using `cadastre.fn_utility_profile` and `cadastre_meta.legalization_regime`.
 */
export async function buildParcelReport(
  eid: string,
  opts?: BuildParcelReportOptions
): Promise<ParcelReportV1> {
  if (opts?.data && !opts.sql) {
    return buildParcelReportFromData(opts.data)
  }

  const algoVersion = opts?.algoVersion ?? PARCEL_REPORT_ALGO_VERSION

  if (opts?.sql) {
    const regimeRes = await opts.sql.query<LegalizationRegimeRule>(
      `SELECT
         id, act, article, title_sl AS "titleSl", effect, applies_to AS "appliesTo",
         cutoff_date::text AS "cutoffDate",
         filing_deadline_date::text AS "filingDeadlineDate",
         effective_from::text AS "effectiveFrom",
         repealed_at::text AS "repealedAt",
         status,
         conditions_json AS "conditionsJson",
         evidence_priority_json AS "evidencePriorityJson",
         legal_basis_url AS "legalBasisUrl",
         explanation_template_sl AS "explanationTemplateSl",
         reviewed_by AS "reviewedBy",
         reviewed_at::text AS "reviewedAt"
       FROM cadastre_meta.legalization_regime
       WHERE status <> 'repealed'
       ORDER BY id`
    )
    const regimes =
      regimeRes.rows.length > 0 ? regimeRes.rows : DEFAULT_LEGALIZATION_REGIMES
    const { fullSha256 } = computeLegalRulesSha256(regimes)

    const snapshotId = opts.data?.snapshotId ?? "active"
    const cached = await opts.sql.query<{ report_json: ParcelReportV1 }>(
      `SELECT report_json
       FROM cadastre.parcel_report_cache
       WHERE parcel_eid = $1
         AND algo_version = $2
         AND snapshot_id = $3
         AND legal_rules_sha256 = $4
         AND (expires_at IS NULL OR expires_at > now())
       LIMIT 1`,
      [eid, algoVersion, snapshotId, fullSha256]
    )
    const cachedRow = cached.rows[0]?.report_json
    if (cachedRow) {
      return ParcelReportV1Schema.parse(cachedRow)
    }

    if (opts.data) {
      const utilityRes = await opts.sql.query<{
        kind: ParcelReportUtility["kind"]
        nearest_distance_m: number | null
        shared_boundary_m: number | null
        intersects: boolean
        is_underground: boolean | null
        operator: string | null
        opuscenost: boolean
      }>(`SELECT * FROM cadastre.fn_utility_profile($1)`, [eid])

      const roadRow = utilityRes.rows.find(
        (u) => u.kind === "road" && !u.opuscenost
      )
      const resolvedUtilities =
        utilityRes.rows.length > 0
          ? utilityRes.rows.map((u) => ({
              parcelEid: eid,
              kind: u.kind,
              nearestDistanceM:
                u.nearest_distance_m === null
                  ? null
                  : Number(u.nearest_distance_m),
              isUnderground: u.is_underground,
              operator: u.operator,
              opuscenost: u.opuscenost,
            }))
          : opts.data.utilities

      const derivedMetrics =
        opts.data.derivedMetrics ??
        (await getOrComputeWaveADerivedMetrics(
          eid,
          {
            elaborateInput: {
              ...opts.data,
              utilities: resolvedUtilities,
            },
            parcelRingD96: opts.data.parcelRingD96,
            roadSharedBoundaryM:
              opts.data.roadSharedBoundaryM ??
              (roadRow?.shared_boundary_m === null ||
              roadRow?.shared_boundary_m === undefined
                ? null
                : Number(roadRow.shared_boundary_m)),
            isCornerParcel: opts.data.isCornerParcel,
            linkedParcelEids: opts.data.linkedParcelEids,
            neighborhood150m: opts.data.neighborhood150m,
          },
          opts.sql
        ))

      const report = buildParcelReportFromData({
        ...opts.data,
        regimes,
        derivedMetrics,
        utilities: resolvedUtilities,
      })

      await opts.sql.query(
        `INSERT INTO cadastre.parcel_report_cache (
           parcel_eid, algo_version, snapshot_id, legal_rules_sha256, report_json, expires_at
         ) VALUES ($1, $2, $3, $4, $5::jsonb, now() + interval '7 days')
         ON CONFLICT (parcel_eid, algo_version, snapshot_id, legal_rules_sha256)
         DO UPDATE SET report_json = EXCLUDED.report_json, created_at = now(), expires_at = EXCLUDED.expires_at`,
        [eid, algoVersion, snapshotId, fullSha256, JSON.stringify(report)]
      )

      return report
    }
  }

  throw new Error(
    `buildParcelReport(${eid}): provide either opts.data or opts.sql with parcel data`
  )
}
