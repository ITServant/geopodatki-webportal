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
import {
  WAVE_B_ALGO_VERSION,
  buildWaveBSummary,
  loadWaveBParcelData,
  type EtnRawRow,
} from "./wave-b-indices.js"
import type { GeoSqlClient } from "../adapters/geohub-drsv-client.js"
import {
  ParcelReportV1Schema,
  type ParcelReportAccessibility,
  type ParcelReportHazardClass,
  type ParcelReportLidarSolar,
  type ParcelReportRoadAccess,
  type ParcelReportSpatialAct,
  type ParcelReportTelecom,
  type ParcelReportUtility,
  type ParcelReportV1,
  type ParcelReportValuationRen,
  type ParcelReportWaveB,
} from "../contracts/parcel-report-v1.js"
import { formatFZ, formatParcelNo } from "../format/slovenian.js"
import { isCityMunicipalityName } from "../opn/deep-opn-resolver.js"

export const PARCEL_REPORT_ALGO_VERSION = WAVE_B_ALGO_VERSION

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
  serviceLayerKey?: string | null
  severityRank?: number | null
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
  waveB?: ParcelReportWaveB | null
  etnMarketMedian?: EtnRawRow | null
  valuationRen?: ParcelReportValuationRen | null
  roadAccess?: ParcelReportRoadAccess | null
  spatialActs?: readonly ParcelReportSpatialAct[]
  accessibility?: ParcelReportAccessibility | null
  lidarSolar?: ParcelReportLidarSolar | null
  telecom?: ParcelReportTelecom | null
  buildingFootprintAffectedDomains?: Record<string, readonly string[]>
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
        rawCode: item.rawCode ?? null,
        serviceLayerKey: item.serviceLayerKey ?? null,
        severityRank: item.severityRank ?? null,
        probabilityClass,
        labelSl: probabilityClass,
        intersectAreaM2: area,
        intersectSharePct: share,
        polygonCount: 1,
      })
    } else {
      existing.polygonCount += 1
      if (
        item.severityRank !== null &&
        item.severityRank !== undefined &&
        (existing.severityRank === null ||
          existing.severityRank === undefined ||
          item.severityRank > existing.severityRank)
      ) {
        existing.severityRank = item.severityRank
      }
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

  const hazardClasses = deduplicateAndGroupHazards(rawHazards)

  const buildingMatrix = input.buildings.map((b) => {
    const baseEval = evaluateBuildingAgainstRegimes(b, regimes, {
      evidenceClass: elaborate.legalizationReadiness.evidenceClass,
      availableEvidenceCount,
      extensionSuspected,
    })

    const explicitDomains =
      input.buildingFootprintAffectedDomains?.[b.stavbaEid]
    let affectedDomains: string[] = []
    const crossCheckDomains = new Set(["flood", "water_protection", "heritage"])
    if (explicitDomains) {
      affectedDomains = [...explicitDomains]
    } else {
      for (const h of hazardClasses) {
        if (
          crossCheckDomains.has(h.domain) &&
          (h.intersectSharePct === null || h.intersectSharePct >= 50)
        ) {
          affectedDomains.push(h.domain)
        }
      }
      if (input.roadCorridor) {
        affectedDomains.push("road_corridor")
      }
    }

    const parcelHasRelevantHazards =
      hazardClasses.some((h) => crossCheckDomains.has(h.domain)) ||
      Boolean(input.roadCorridor)

    const buildingFootprintDirectlyAffected = affectedDomains.length > 0
    const parcelCornerOnly =
      !buildingFootprintDirectlyAffected && parcelHasRelevantHazards

    const DOMAIN_LABEL_SL: Record<string, string> = {
      flood: "poplavna zaščita",
      water_protection: "vodovarstvena zaščita",
      heritage: "kulturna dediščina",
      road_corridor: "varovalni pas ceste",
      landslide: "plazovitost",
      nature: "varstvo narave",
    }
    const formatAffectedDomainsSl = (domains: readonly string[]): string => {
      const hasFlood = domains.includes("flood")
      const hasWaterProt = domains.includes("water_protection")
      const parts: string[] = []
      if (hasFlood && hasWaterProt) {
        parts.push("poplavna in vodovarstvena zaščita")
      } else if (hasFlood) {
        parts.push("poplavna zaščita")
      } else if (hasWaterProt) {
        parts.push("vodovarstvena zaščita")
      }
      for (const d of domains) {
        if (d === "flood" || d === "water_protection") continue
        parts.push(DOMAIN_LABEL_SL[d] ?? d)
      }

      return parts.join(", ")
    }

    const summarySl = buildingFootprintDirectlyAffected
      ? `Tloris stavbe neposredno sega v območje omejitev (${formatAffectedDomainsSl(affectedDomains)}).`
      : parcelCornerOnly
        ? "Omejitev zadeva le rob parcele; tloris evidentirane stavbe ni neposredno prizadet."
        : "Tloris stavbe ni v območju zaznanih omejitev."

    return {
      ...baseEval,
      hazardCrossCheck: {
        buildingFootprintDirectlyAffected,
        parcelCornerOnly,
        affectedDomains,
        summarySl,
      },
    }
  })

  // Update mnenjedajalci basis with building-footprint cross-check precision
  if (buildingMatrix.length > 0) {
    const anyDirect = buildingMatrix.some(
      (bm) => bm.hazardCrossCheck?.buildingFootprintDirectlyAffected
    )
    const anyCornerOnly = buildingMatrix.some(
      (bm) => bm.hazardCrossCheck?.parcelCornerOnly
    )
    for (const m of elaborate.legalizationReadiness.mnenjedajalci) {
      if (anyDirect) {
        m.basis = `${m.basis} (neposreden vpliv na tloris stavbe)`
      } else if (anyCornerOnly) {
        m.basis = `${m.basis} (vpliv omejen na rob parcele izven tlorisa stavbe)`
      }
    }
  }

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

  const utilityDistances = buildCanonicalUtilityProfile(input.utilities)
  const derivedMetrics =
    input.derivedMetrics ??
    computeWaveADerivedMetrics({
      elaborateInput: input,
      parcelRingD96: input.parcelRingD96,
      roadSharedBoundaryM: input.roadSharedBoundaryM,
      isCornerParcel: input.isCornerParcel,
      linkedParcelEids: input.linkedParcelEids,
      neighborhood150m: input.neighborhood150m,
    })

  const parseOpnNumeric = (paramKey: string): number | null => {
    const rule = input.opnRules.find((r) =>
      r.parameter.toUpperCase().includes(paramKey)
    )
    if (!rule) return null
    const raw = rule.value
    const hasPct = raw.includes("%")
    // Strip article/decree citations (e.g. "(29. člen)", "29. člen") before extracting
    // the first numeric token so citation numbers never masquerade as FZ/FI values.
    const sanitized = raw
      .replaceAll(/\([^)]*člen[^)]*\)/gi, " ")
      .replaceAll(/\b\d+\.\s*člen[a-z]?\b/gi, " ")
    const match = /(\d+(?:[.,]\d+)?)/.exec(sanitized)
    if (!match) return null
    const n = Number(match[1]!.replace(",", "."))
    if (!Number.isFinite(n) || n <= 0) return null
    // Normalize percentage-encoded FZ (e.g. "40 %" or "40" -> 0.40) and enforce physical bounds
    if (paramKey === "FZ") {
      if (hasPct || (n > 1 && n <= 100)) return n / 100
      if (n > 1) return null
    }
    if (paramKey === "FI") {
      if (hasPct) return n / 100
      if (n > 10) return null
    }

    return n
  }

  const fzMax = parseOpnNumeric("FZ")
  const fiMax = parseOpnNumeric("FI")
  const existingFootprintM2 = input.buildings.reduce(
    (s, b) => s + (b.footprintAreaM2 ?? 0),
    0
  )
  const existingGfaM2 = input.buildings.reduce(
    (s, b) => s + (b.footprintAreaM2 ?? 0) * Math.max(1, b.floors ?? 1),
    0
  )

  const spatialActs = input.spatialActs ?? []
  for (const act of spatialActs) {
    if (act.actType === "OPPN") {
      elaborate.legalizationReadiness.mnenjedajalci.push({
        agency: "OBCINA",
        basis: `Občinski podrobni prostorski načrt (${act.actCode}: ${act.actTitle}, status: ${act.status})`,
        severity: "caution",
      })
    } else if (act.actType === "DPN") {
      elaborate.legalizationReadiness.mnenjedajalci.push({
        agency: "MNVP",
        basis: `Državni prostorski načrt (${act.actCode}: ${act.actTitle}, status: ${act.status})`,
        severity: "caution",
      })
    }
  }

  const waveB =
    input.waveB ??
    buildWaveBSummary({
      areaOfficialM2: elaborate.parcel.areaOfficialM2,
      boundaryStatus: elaborate.parcel.boundaryStatus,
      nrpBreakdown,
      utilityDistances,
      hazardClasses,
      derivedMetrics,
      existingFz: elaborate.geometry.existingFz,
      elevM: input.terrain.elevM,
      slopeDeg: input.terrain.slopeDeg,
      aspect: input.terrain.aspect,
      etnMarketMedian: input.etnMarketMedian,
      valuationRen: input.valuationRen,
      roadAccess: input.roadAccess,
      spatialActs,
      accessibility: input.accessibility,
      lidarSolar: input.lidarSolar,
      telecom: input.telecom,
      roadCorridor: input.roadCorridor,
      zgsForestZone: input.zgsForestZone ?? null,
      fzMax,
      fiMax,
      existingFootprintM2,
      existingGfaM2,
      inscribedRectAreaM2: elaborate.geometry.maxInscribedRectAreaM2 ?? null,
      hasExistingBuilding: input.buildings.length > 0,
    })

  return ParcelReportV1Schema.parse({
    schemaVersion: "1.0",
    algoVersion: WAVE_B_ALGO_VERSION,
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
    utilityDistances,
    hazardClasses,
    legalizationEvidenceClass: elaborate.legalizationReadiness.evidenceClass,
    legalizationStatus: elaborate.legalizationReadiness.existenceTest2005,
    legalRulesHash: shortHash,
    legalVerifiedAt,
    unreviewedRegimeBadgeSl,
    buildingMatrix,
    derivedMetrics,
    waveB,
    legacyReport: elaborate,
  })
}

export interface BuildParcelReportOptions {
  sql?: GeoSqlClient
  mergedEids?: string[]
  data?: BuildParcelReportDataInput
  algoVersion?: string
}

function isStaleCachedParcelReport(report: ParcelReportV1): boolean {
  const muni = report.municipality.trim()
  const koName = report.koName.trim()
  if (!muni || muni.toLowerCase() === koName.toLowerCase()) {
    return true
  }
  if (/^občina\s+občina/i.test(muni)) {
    return true
  }
  if (isCityMunicipalityName(muni) && !/^mestna\s+občina\s+/i.test(muni)) {
    return true
  }

  const hasActiveUtilities = report.utilityDistances.some(
    (u) => !u.opuscenost && (u.intersects || u.nearestDistanceM !== null)
  )
  const komunalna = report.waveB?.compositeIndices.find(
    (c) => c.key === "komunalna_dostopnost"
  )
  if (hasActiveUtilities && (!komunalna || komunalna.score === 0)) {
    return true
  }

  const hasRoadUtility = report.utilityDistances.some(
    (u) =>
      u.kind === "road" &&
      !u.opuscenost &&
      (u.intersects || (u.nearestDistanceM ?? Infinity) <= 15)
  )
  if (
    hasRoadUtility &&
    (report.waveB?.knockoutFlags ?? []).some((f) =>
      `${f.code} ${f.labelSl}`.includes("Brez neposrednega cestnega dostopa")
    )
  ) {
    return true
  }

  if (
    report.waveB?.compositeIndices.some((c) =>
      c.inputs.some((i) => i.earnedPts > i.weightPts)
    )
  ) {
    return true
  }

  const headroom = report.waveB?.buildableHeadroom
  if (headroom) {
    if (
      headroom.fzMax !== null &&
      (headroom.fzMax <= 0 || headroom.fzMax > 1)
    ) {
      return true
    }
    if (
      headroom.fiMax !== null &&
      (headroom.fiMax <= 0 || headroom.fiMax > 10)
    ) {
      return true
    }
    if (
      headroom.remainingFootprintM2 !== null &&
      report.areaOfficialM2 > 0 &&
      headroom.remainingFootprintM2 > report.areaOfficialM2
    ) {
      return true
    }
    if (
      headroom.fzMax !== null &&
      headroom.remainingFootprintM2 !== null &&
      headroom.existingFootprintM2 >= report.areaOfficialM2 * headroom.fzMax &&
      headroom.remainingFootprintM2 > 0
    ) {
      return true
    }
  }

  const maxInscribedRect =
    report.legacyReport?.geometry?.maxInscribedRectAreaM2 ?? 0
  if (maxInscribedRect > 0) {
    const gradbeni = report.waveB?.compositeIndices.find(
      (c) => c.key === "gradbeni_potencial"
    )
    const envInp = gradbeni?.inputs.find((i) => i.key === "envelope_adequacy")
    if (envInp?.available && envInp.earnedPts === 0) {
      return true
    }
  }

  return false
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
    if (cachedRow && !isStaleCachedParcelReport(cachedRow)) {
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
      const dbUtilitiesByKind = new Map<
        string,
        (typeof opts.data.utilities)[number]
      >(
        utilityRes.rows.map((u) => [
          u.kind,
          {
            parcelEid: eid,
            kind: u.kind,
            nearestDistanceM:
              u.nearest_distance_m === null
                ? null
                : Number(u.nearest_distance_m),
            isUnderground: u.is_underground,
            operator: u.operator,
            opuscenost: u.opuscenost,
          },
        ])
      )
      for (const fallbackUtil of opts.data.utilities) {
        const existing = dbUtilitiesByKind.get(fallbackUtil.kind)
        if (
          !existing ||
          (existing.nearestDistanceM === null &&
            fallbackUtil.nearestDistanceM !== null) ||
          (existing.nearestDistanceM !== null &&
            fallbackUtil.nearestDistanceM !== null &&
            fallbackUtil.nearestDistanceM < existing.nearestDistanceM)
        ) {
          dbUtilitiesByKind.set(fallbackUtil.kind, fallbackUtil)
        }
      }
      const resolvedUtilities =
        dbUtilitiesByKind.size > 0
          ? Array.from(dbUtilitiesByKind.values())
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

      const loadedWaveB = await loadWaveBParcelData(
        eid,
        opts.data.municipality,
        opts.data.koId,
        opts.sql
      )

      const report = buildParcelReportFromData({
        ...opts.data,
        regimes,
        derivedMetrics,
        utilities: resolvedUtilities,
        etnMarketMedian:
          opts.data.etnMarketMedian ?? loadedWaveB.etnMarketMedian,
        valuationRen: opts.data.valuationRen ?? loadedWaveB.valuationRen,
        roadAccess: opts.data.roadAccess ?? loadedWaveB.roadAccess,
        spatialActs: opts.data.spatialActs ?? loadedWaveB.spatialActs,
        accessibility: opts.data.accessibility ?? loadedWaveB.accessibility,
        lidarSolar: opts.data.lidarSolar ?? loadedWaveB.lidarSolar,
        telecom: opts.data.telecom ?? loadedWaveB.telecom,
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
