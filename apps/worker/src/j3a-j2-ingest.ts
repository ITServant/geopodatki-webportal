import type { SqlExecutor } from "@itservant/core/worker"

import {
  executeFailClosedPipelineRun,
  type PipelineRunResult,
} from "./s51-etl-ingest.js"
import type { WorkerLoggerLike } from "./wave-b-ingest.js"

export const JGP_API_BASE = "https://ipi.eprostor.gov.si/jgp-service-api"
export const JGP_REFERER = "https://ipi.eprostor.gov.si/jgp/data"
export const EMV_128_REF_DATE = "2025-01-01"
export const EV_361_REF_DATE = "2025-01-01"

export const J3A_J2_ENDPOINTS = {
  kn155: `${JGP_API_BASE}/display-views/groups/155/composite-products/61/file?filterParam=DRZAVA&filterValue=1`,
  kn156: `${JGP_API_BASE}/display-views/groups/156/composite-products/5/file?filterParam=DRZAVA&filterValue=1`,
  kn124: `${JGP_API_BASE}/display-views/groups/124/composite-products/8/file?filterParam=DRZAVA&filterValue=1`,
  // EMV 128 static file endpoint has NO /file suffix.
  emv128: `${JGP_API_BASE}/display-views/groups/128/files/321`,
  ev361: `${JGP_API_BASE}/display-views/groups/361/composite-products/361/file?filterParam=DRZAVA&filterValue=1`,
} as const

export type J3aJ2DatasetKey = keyof typeof J3A_J2_ENDPOINTS

export const EV361_ALLOWED_TABLES = [
  "PARCELA",
  "PARC_ENOTA",
  "DEL_STAVBE_ENOTA",
  "SIF_MODEL",
] as const

export type Ev361AllowedTable = (typeof EV361_ALLOWED_TABLES)[number]

/**
 * Explicitly forbidden EV 361 CSVs containing personal/ownership data
 * (excluded per ZKN 126 / ZVOP-2).
 */
export const EV361_FORBIDDEN_TABLES_RE =
  /(?:^|_)(OSEBA|LASTNIK_POVEZANIH_PARCEL|IMETNIK_LASTNISTVA|PRAVICA_LASTNISTVA|UPRAVLJAVEC_)/i

/**
 * Strips embedded NUL bytes (seen in KN 155 OPOMBA DBF fields) and trims.
 */
export function sanitizeDbfString(
  raw: string | null | undefined
): string | null {
  if (raw === null || raw === undefined) return null
  const cleaned = raw.replaceAll("\0", "").trim()

  return cleaned.length > 0 ? cleaned : null
}

/**
 * Parses DBF numeric strings where overflow/missing values are encoded as `***`.
 */
export function parseDbfNullableInt(
  raw: string | null | undefined
): number | null {
  const cleaned = sanitizeDbfString(raw)
  if (!cleaned || /^\*+$/.test(cleaned)) return null
  const num = Number(cleaned)

  return Number.isFinite(num) ? Math.trunc(num) : null
}

/**
 * Parses DBF 19-digit ID strings (e.g. KN 156 VODOVARSTV/GOZDNI_REZ/VAROVALNI_)
 * where empty values are encoded as `*******************`.
 */
export function parseDbfNullableBigIntString(
  raw: string | null | undefined
): string | null {
  const cleaned = sanitizeDbfString(raw)
  if (!cleaned || /^\*+$/.test(cleaned)) return null
  if (!/^-?\d+$/.test(cleaned)) return null

  return cleaned
}

/**
 * Parses DBF date strings (`YYYYMMDD`) into ISO `YYYY-MM-DD`, returning `null`
 * for empty or `00000000` values.
 */
export function parseDbfDate(raw: string | null | undefined): string | null {
  const cleaned = sanitizeDbfString(raw)
  if (!cleaned || cleaned === "00000000" || !/^\d{8}$/.test(cleaned)) {
    return null
  }
  const yyyy = cleaned.slice(0, 4)
  const mm = cleaned.slice(4, 6)
  const dd = cleaned.slice(6, 8)
  if (mm === "00" || dd === "00") return null

  return `${yyyy}-${mm}-${dd}`
}

/**
 * KN 124 ships 114,992 polygons plus 1 degenerate line feature in
 * `KN_SLO_BONITETE_BONITETE_line.*` which must be skipped.
 */
export function shouldSkipKn124Shapefile(entryName: string): boolean {
  return /BONITETE_line\./i.test(entryName)
}

/**
 * Strict allowlist classifier for EV 361 CSV entries.
 * Returns the matched table name or `null` if the file must be skipped.
 */
export function classifyEv361Entry(fileName: string): Ev361AllowedTable | null {
  const base = fileName.replace(/^.*\//, "").replace(/\.csv$/i, "")
  if (EV361_FORBIDDEN_TABLES_RE.test(base)) {
    return null
  }
  // Match longest/most specific token first so DEL_STAVBE_ENOTA != PARC_ENOTA.
  if (/(?:^|_)DEL_STAVBE_ENOTA(?:_|$)/i.test(base)) return "DEL_STAVBE_ENOTA"
  if (/(?:^|_)PARC_ENOTA(?:_|$)/i.test(base)) return "PARC_ENOTA"
  if (/(?:^|_)SIF_MODEL(?:_|$)/i.test(base)) return "SIF_MODEL"
  if (/(?:^|_)PARCELA(?:_|$)/i.test(base)) return "PARCELA"

  return null
}

export interface Ev361ParcelRow {
  eidParcela: string
  koSifko: number | null
  parcela: string | null
  povrsinaM2?: number | null
}

export interface Ev361ParcEnotaRow {
  idParcEnota: string
  eidParcela: string
  idModel: string
  delezPovrsine: number | null
  raven: string | null
  posplosenaVrednost: number | null
}

export interface Ev361AggregatedParcelValuation {
  eid: string
  koId: number | null
  parcelNo: string | null
  modelCode: string | null
  valueLevel: string | null
  generalizedValueEur: number
  valueEurM2: number | null
  subjectType: "parcel"
  matchMethod: "eid"
  refDate: string
  modelBreakdown: {
    id_parc_enota: string
    id_model: string
    raven: string | null
    delez_povrsine: number | null
    posplosena_vrednost: number | null
  }[]
}

/**
 * Joins `PARC_ENOTA` rows to `PARCELA` on `EID_PARCELA` (since `PARC_ENOTA`
 * has no `KO_ID`/`ST_PARCELE`), sums `POSPLOSENA_VREDNOST` into
 * `generalizedValueEur`, and keeps all per-unit rows in `modelBreakdown`.
 */
export function aggregateEv361ParcelUnits(
  parcels: readonly Ev361ParcelRow[],
  units: readonly Ev361ParcEnotaRow[],
  refDate: string = EV_361_REF_DATE
): Ev361AggregatedParcelValuation[] {
  const parcelByEid = new Map<string, Ev361ParcelRow>()
  for (const p of parcels) {
    const eid = p.eidParcela.trim()
    if (eid) parcelByEid.set(eid, p)
  }

  const grouped = new Map<string, Ev361ParcEnotaRow[]>()
  for (const u of units) {
    const eid = u.eidParcela.trim()
    if (!eid) continue
    const list = grouped.get(eid)
    if (list) list.push(u)
    else grouped.set(eid, [u])
  }

  const out: Ev361AggregatedParcelValuation[] = []
  for (const [eid, rows] of grouped) {
    const parcel = parcelByEid.get(eid)
    let totalValue = 0
    let dominant: Ev361ParcEnotaRow | null = null
    let dominantShare = -1

    const modelBreakdown = rows.map((r) => {
      const val =
        r.posplosenaVrednost !== null && Number.isFinite(r.posplosenaVrednost)
          ? r.posplosenaVrednost
          : 0
      totalValue += val
      const share =
        r.delezPovrsine !== null && Number.isFinite(r.delezPovrsine)
          ? r.delezPovrsine
          : -1
      if (dominant === null || share > dominantShare) {
        dominant = r
        dominantShare = share
      }

      return {
        id_parc_enota: r.idParcEnota,
        id_model: r.idModel,
        raven: r.raven,
        delez_povrsine: r.delezPovrsine,
        posplosena_vrednost: r.posplosenaVrednost,
      }
    })

    const roundedTotal = Math.round(totalValue * 100) / 100
    const area =
      parcel?.povrsinaM2 !== null &&
      parcel?.povrsinaM2 !== undefined &&
      Number.isFinite(parcel.povrsinaM2) &&
      parcel.povrsinaM2 > 0
        ? parcel.povrsinaM2
        : null

    const dom = dominant as Ev361ParcEnotaRow | null

    out.push({
      eid,
      koId: parcel?.koSifko ?? null,
      parcelNo: parcel?.parcela ?? null,
      modelCode: dom?.idModel ?? null,
      valueLevel: dom?.raven ?? null,
      generalizedValueEur: roundedTotal,
      valueEurM2:
        area !== null ? Math.round((roundedTotal / area) * 100) / 100 : null,
      subjectType: "parcel",
      matchMethod: "eid",
      refDate,
      modelBreakdown,
    })
  }

  return out
}

export interface Kn155Record {
  eidOmejit: string
  vrstaId: number | null
  virOmejit: number | null
  obId: string | null
  stAkta: string | null
  opisUrl: string | null
  veljavnostOd: string | null
  veljavnostDo: string | null
  datumSpre: string | null
  datumObja: string | null
  datumZkn: string | null
  datumSys: string | null
  naslovObc: string | null
  geomWkt: string
}

export interface Kn156Record {
  posebniReId: string
  vodovarstvId: string | null
  gozdniRezId: string | null
  varovalniId: string | null
  zaprtiGozId: string | null
  maskaOom: string
  datumSys: string | null
  geomWkt: string
}

export interface Kn124Record {
  eidBonite: string
  boniteta: number
  povrsinaM2: number | null
  tockeKlim: number | null
  tockePose: number | null
  tockeReli: number | null
  tockeTla: number | null
  datumSys: string | null
  geomWkt: string
}

export interface Emv128Record {
  modelCode: string
  zoneId: string
  zoneName: string
  valueLevel: number
  validFrom: string | null
  refDate: string
  geomWkt: string
}

export async function ingestKn155SubdivisionConsentZones(
  geoSql: SqlExecutor,
  opts: {
    records: readonly Kn155Record[]
    datumStanja?: string | null
    logger?: WorkerLoggerLike
  }
): Promise<PipelineRunResult> {
  return executeFailClosedPipelineRun(geoSql, {
    datasetKey: "KN_155_OMEJITVE",
    sourceRegister: "GURS_KN_155",
    datumStanja: opts.datumStanja ?? null,
    stage: async () => ({
      rowCount: opts.records.length,
      datumStanja: opts.datumStanja ?? null,
    }),
    swap: async (runId) => {
      for (const r of opts.records) {
        await geoSql(
          `INSERT INTO cadastre.kn_subdivision_consent_zones (
             eid_omejit, vrsta_id, vir_omejit, ob_id, st_akta, opis_url,
             veljavnost_od, veljavnost_do, datum_spre, datum_obja, datum_zkn,
             datum_sys, naslov_obc, geom, datum_stanja, pipeline_run_id
           ) VALUES (
             $1, $2, $3, $4::bigint, $5, $6,
             $7::date, $8::date, $9::date, $10::date, $11::date,
             $12::date, $13, ST_Multi(ST_GeomFromText($14, 3794)), $15::date, $16::uuid
           )
           ON CONFLICT (eid_omejit) DO UPDATE SET
             vrsta_id = EXCLUDED.vrsta_id,
             vir_omejit = EXCLUDED.vir_omejit,
             ob_id = EXCLUDED.ob_id,
             st_akta = EXCLUDED.st_akta,
             opis_url = EXCLUDED.opis_url,
             veljavnost_od = EXCLUDED.veljavnost_od,
             veljavnost_do = EXCLUDED.veljavnost_do,
             datum_spre = EXCLUDED.datum_spre,
             datum_obja = EXCLUDED.datum_obja,
             datum_zkn = EXCLUDED.datum_zkn,
             datum_sys = EXCLUDED.datum_sys,
             naslov_obc = EXCLUDED.naslov_obc,
             geom = EXCLUDED.geom,
             datum_stanja = EXCLUDED.datum_stanja,
             pipeline_run_id = EXCLUDED.pipeline_run_id`,
          [
            r.eidOmejit,
            r.vrstaId,
            r.virOmejit,
            r.obId,
            r.stAkta,
            r.opisUrl,
            r.veljavnostOd,
            r.veljavnostDo,
            r.datumSpre,
            r.datumObja,
            r.datumZkn,
            r.datumSys,
            r.naslovObc,
            r.geomWkt,
            opts.datumStanja ?? null,
            runId,
          ]
        )
      }
      opts.logger?.info("Swapped KN 155 subdivision consent zones", {
        runId,
        count: opts.records.length,
      })
    },
  })
}

export async function ingestKn156RegimeZones(
  geoSql: SqlExecutor,
  opts: {
    records: readonly Kn156Record[]
    datumStanja?: string | null
    logger?: WorkerLoggerLike
  }
): Promise<PipelineRunResult> {
  return executeFailClosedPipelineRun(geoSql, {
    datasetKey: "KN_156_POS_REZIMI",
    sourceRegister: "GURS_KN_156",
    datumStanja: opts.datumStanja ?? null,
    stage: async () => ({
      rowCount: opts.records.length,
      datumStanja: opts.datumStanja ?? null,
    }),
    swap: async (runId) => {
      for (const r of opts.records) {
        await geoSql(
          `INSERT INTO cadastre.kn_regime_zones (
             posebni_re_id, vodovarstv_id, gozdni_rez_id, varovalni_id,
             zaprti_goz_id, maska_oom, datum_sys, geom, datum_stanja, pipeline_run_id
           ) VALUES (
             $1::bigint, $2::bigint, $3::bigint, $4::bigint,
             $5::bigint, $6, $7::date, ST_Multi(ST_GeomFromText($8, 3794)), $9::date, $10::uuid
           )
           ON CONFLICT (posebni_re_id) DO UPDATE SET
             vodovarstv_id = EXCLUDED.vodovarstv_id,
             gozdni_rez_id = EXCLUDED.gozdni_rez_id,
             varovalni_id = EXCLUDED.varovalni_id,
             zaprti_goz_id = EXCLUDED.zaprti_goz_id,
             maska_oom = EXCLUDED.maska_oom,
             datum_sys = EXCLUDED.datum_sys,
             geom = EXCLUDED.geom,
             datum_stanja = EXCLUDED.datum_stanja,
             pipeline_run_id = EXCLUDED.pipeline_run_id`,
          [
            r.posebniReId,
            r.vodovarstvId,
            r.gozdniRezId,
            r.varovalniId,
            r.zaprtiGozId,
            r.maskaOom,
            r.datumSys,
            r.geomWkt,
            opts.datumStanja ?? null,
            runId,
          ]
        )
      }
      opts.logger?.info("Swapped KN 156 special regime zones", {
        runId,
        count: opts.records.length,
      })
    },
  })
}

export async function ingestKn124Boniteta(
  geoSql: SqlExecutor,
  opts: {
    records: readonly Kn124Record[]
    datumStanja?: string | null
    logger?: WorkerLoggerLike
  }
): Promise<PipelineRunResult> {
  return executeFailClosedPipelineRun(geoSql, {
    datasetKey: "KN_124_BONITETE",
    sourceRegister: "GURS_KN_124",
    datumStanja: opts.datumStanja ?? null,
    stage: async () => ({
      rowCount: opts.records.length,
      datumStanja: opts.datumStanja ?? null,
    }),
    swap: async (runId) => {
      for (const r of opts.records) {
        await geoSql(
          `INSERT INTO cadastre.kn_boniteta (
             eid_bonite, boniteta, povrsina_m2, tocke_klim, tocke_pose,
             tocke_reli, tocke_tla, datum_sys, geom, datum_stanja, pipeline_run_id
           ) VALUES (
             $1, $2, $3, $4, $5,
             $6, $7, $8::date, ST_Multi(ST_GeomFromText($9, 3794)), $10::date, $11::uuid
           )
           ON CONFLICT (eid_bonite) DO UPDATE SET
             boniteta = EXCLUDED.boniteta,
             povrsina_m2 = EXCLUDED.povrsina_m2,
             tocke_klim = EXCLUDED.tocke_klim,
             tocke_pose = EXCLUDED.tocke_pose,
             tocke_reli = EXCLUDED.tocke_reli,
             tocke_tla = EXCLUDED.tocke_tla,
             datum_sys = EXCLUDED.datum_sys,
             geom = EXCLUDED.geom,
             datum_stanja = EXCLUDED.datum_stanja,
             pipeline_run_id = EXCLUDED.pipeline_run_id`,
          [
            r.eidBonite,
            r.boniteta,
            r.povrsinaM2,
            r.tockeKlim,
            r.tockePose,
            r.tockeReli,
            r.tockeTla,
            r.datumSys,
            r.geomWkt,
            opts.datumStanja ?? null,
            runId,
          ]
        )
      }
      opts.logger?.info("Swapped KN 124 boniteta polygons", {
        runId,
        count: opts.records.length,
      })
    },
  })
}

export async function ingestEmv128Zones(
  geoSql: SqlExecutor,
  opts: {
    records: readonly Emv128Record[]
    datumStanja?: string | null
    logger?: WorkerLoggerLike
  }
): Promise<PipelineRunResult> {
  return executeFailClosedPipelineRun(geoSql, {
    datasetKey: "EMV_128_ZONES",
    sourceRegister: "GURS_EMV_128",
    datumStanja: opts.datumStanja ?? EMV_128_REF_DATE,
    stage: async () => ({
      rowCount: opts.records.length,
      datumStanja: opts.datumStanja ?? EMV_128_REF_DATE,
    }),
    swap: async (runId) => {
      for (const r of opts.records) {
        await geoSql(
          `INSERT INTO cadastre.emv_zones (
             model_code, zone_id, zone_name, value_level, valid_from, ref_date,
             geom, datum_stanja, pipeline_run_id
           ) VALUES (
             $1, $2::bigint, $3, $4, $5::date, $6::date,
             ST_Multi(ST_GeomFromText($7, 3794)), $8::date, $9::uuid
           )
           ON CONFLICT (model_code, zone_id, ref_date) DO UPDATE SET
             zone_name = EXCLUDED.zone_name,
             value_level = EXCLUDED.value_level,
             valid_from = EXCLUDED.valid_from,
             geom = EXCLUDED.geom,
             datum_stanja = EXCLUDED.datum_stanja,
             pipeline_run_id = EXCLUDED.pipeline_run_id`,
          [
            r.modelCode,
            r.zoneId,
            r.zoneName,
            r.valueLevel,
            r.validFrom,
            r.refDate,
            r.geomWkt,
            opts.datumStanja ?? EMV_128_REF_DATE,
            runId,
          ]
        )
      }
      opts.logger?.info("Swapped EMV 128 valuation zones", {
        runId,
        count: opts.records.length,
      })
    },
  })
}

export async function ingestEv361Valuations(
  geoSql: SqlExecutor,
  opts: {
    rows: readonly Ev361AggregatedParcelValuation[]
    datumStanja?: string | null
    logger?: WorkerLoggerLike
  }
): Promise<PipelineRunResult> {
  return executeFailClosedPipelineRun(geoSql, {
    datasetKey: "EV_361_VALUATIONS",
    sourceRegister: "GURS_EV_361",
    datumStanja: opts.datumStanja ?? EV_361_REF_DATE,
    stage: async () => ({
      rowCount: opts.rows.length,
      datumStanja: opts.datumStanja ?? EV_361_REF_DATE,
    }),
    swap: async (runId) => {
      for (const r of opts.rows) {
        await geoSql(
          `INSERT INTO cadastre.parcel_valuation_ren (
             eid, ko_id, parcel_no, model_code, value_level,
             generalized_value_eur, value_eur_m2, ref_date, datum_stanja,
             pipeline_run_id, subject_type, match_method, model_breakdown,
             source_attribution, updated_at
           ) VALUES (
             $1, $2, $3, $4, $5,
             $6, $7, $8::date, $9::date,
             $10::uuid, $11, $12, $13::jsonb,
             'GURS EV 361 (ZMVN-1)', now()
           )
           ON CONFLICT (eid) DO UPDATE SET
             ko_id = EXCLUDED.ko_id,
             parcel_no = EXCLUDED.parcel_no,
             model_code = EXCLUDED.model_code,
             value_level = EXCLUDED.value_level,
             generalized_value_eur = EXCLUDED.generalized_value_eur,
             value_eur_m2 = EXCLUDED.value_eur_m2,
             ref_date = EXCLUDED.ref_date,
             datum_stanja = EXCLUDED.datum_stanja,
             pipeline_run_id = EXCLUDED.pipeline_run_id,
             subject_type = EXCLUDED.subject_type,
             match_method = EXCLUDED.match_method,
             model_breakdown = EXCLUDED.model_breakdown,
             source_attribution = EXCLUDED.source_attribution,
             updated_at = now()`,
          [
            r.eid,
            r.koId,
            r.parcelNo,
            r.modelCode,
            r.valueLevel,
            r.generalizedValueEur,
            r.valueEurM2,
            r.refDate,
            opts.datumStanja ?? EV_361_REF_DATE,
            runId,
            r.subjectType,
            r.matchMethod,
            JSON.stringify(r.modelBreakdown),
          ]
        )
      }
      opts.logger?.info("Swapped EV 361 valuations", {
        runId,
        count: opts.rows.length,
      })
    },
  })
}
