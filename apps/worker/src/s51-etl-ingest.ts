import { createHash, randomUUID } from "node:crypto"

import type { SqlExecutor } from "@itservant/core/worker"

import type { WorkerLoggerLike } from "./wave-b-ingest.js"

const DEFAULT_EVRD_WFS_URL =
  "https://storitve.eprostor.gov.si/ows-ins-wfs/services/wfs?service=WFS&version=2.0.0&request=GetFeature&typeNames=ps:ProtectedSite&outputFormat=application/json"
const DEFAULT_GURS_KN_WFS_URL = "https://ipi.eprostor.gov.si/wfs-si-gurs-kn/wfs"

const URBAN_MUNICIPALITY_CODES = new Set([
  "061", // Ljubljana (MOL)
  "070", // Maribor
  "011", // Celje
  "052", // Kranj
  "050", // Koper
  "085", // Novo mesto
  "133", // Velenje
  "084", // Nova Gorica
  "096", // Ptuj
  "080", // Murska Sobota
  "112", // Slovenj Gradec
  "054", // Krško
])

function round2(v: number): number {
  return Math.round(v * 100) / 100
}

function todayIsoDate(): string {
  const now = new Date()

  return now.toISOString().slice(0, 10)
}

function parseOptionalNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null
  const str = String(raw).trim()
  if (str.length === 0) return null
  const n = Number(str.replaceAll(",", "."))

  return Number.isFinite(n) ? n : null
}

function parseOptionalInt(raw: unknown): number | null {
  const n = parseOptionalNumber(raw)

  return n !== null ? Math.trunc(n) : null
}

async function upsertDatasetSnapshot(
  geoSql: SqlExecutor,
  opts: {
    datasetKey: string
    source: string
    asOf: string
    cadenceDays: number
    rowCount: number
    snapshotId: string
  }
): Promise<void> {
  await geoSql(
    `INSERT INTO cadastre.dataset_snapshot (
       dataset_key, source, as_of, cadence_days, row_count, snapshot_id, updated_at
     ) VALUES ($1, $2, $3::date, $4, $5, $6::uuid, now())
     ON CONFLICT (dataset_key) DO UPDATE SET
       source = EXCLUDED.source,
       as_of = EXCLUDED.as_of,
       cadence_days = EXCLUDED.cadence_days,
       row_count = EXCLUDED.row_count,
       snapshot_id = EXCLUDED.snapshot_id,
       updated_at = now()`,
    [
      opts.datasetKey,
      opts.source,
      opts.asOf,
      opts.cadenceDays,
      opts.rowCount,
      opts.snapshotId,
    ]
  )
}

/* -------------------------------------------------------------------------- */
/* S51.2.1 — eVRD + RNPD Ingest & Unified Protection Regime Backfill          */
/* -------------------------------------------------------------------------- */

export interface ProtectionRegimeInput {
  externalId: string
  source: "ZVKD" | "DRSV" | "ARSO" | "ZGS" | "MKGP"
  kind: string
  tier?: "spomenik" | "vplivno_obmocje" | string | null
  esdId?: string | null
  nameSl: string
  legalRef?: string | null
  severity: "info" | "caution" | "blocking"
  geomGeoJson: Record<string, unknown>
  asOf?: string
}

export function classifyEvrdTierAndSeverity(raw: {
  tier?: string | null
  kind?: string | null
  nameSl?: string | null
}): {
  tier: "spomenik" | "vplivno_obmocje"
  severity: "blocking" | "caution"
} {
  const text =
    `${raw.tier ?? ""} ${raw.kind ?? ""} ${raw.nameSl ?? ""}`.toLowerCase()
  if (
    text.includes("spomenik") ||
    text.includes("monument") ||
    text.includes("drzavnega pomena")
  ) {
    return { tier: "spomenik", severity: "blocking" }
  }

  return { tier: "vplivno_obmocje", severity: "caution" }
}

export async function ingestEvrdRnpdProtectionRegimes(opts: {
  geoSql: SqlExecutor
  records?: readonly ProtectionRegimeInput[]
  evrdUrl?: string
  backfillExisting?: boolean
  asOf?: string
  snapshotId?: string
  fetchFn?: typeof fetch
  logger?: WorkerLoggerLike
}): Promise<{
  processed: number
  backfilled: number
  offlineFallback: boolean
}> {
  const snapshotId = opts.snapshotId ?? randomUUID()
  const asOf = opts.asOf ?? todayIsoDate()
  let records = [...(opts.records ?? [])]
  let offlineFallback = false

  if (records.length === 0) {
    const fetchImpl = opts.fetchFn ?? fetch
    const url = opts.evrdUrl ?? DEFAULT_EVRD_WFS_URL
    try {
      const res = await fetchImpl(url, {
        headers: { "user-agent": "geopodatki.si/1.1 (+https://geopodatki.si)" },
        signal: AbortSignal.timeout(15_000),
      })
      if (res.ok) {
        const json = (await res.json()) as {
          features?: {
            id?: string
            geometry?: Record<string, unknown>
            properties?: Record<string, unknown>
          }[]
        }
        records = (json.features ?? [])
          .filter((f) => f.geometry)
          .map((f, idx) => {
            const props = f.properties ?? {}
            const esdId = props.ESD
              ? String(props.ESD)
              : props.esd_id
                ? String(props.esd_id)
                : null
            const nameSl = String(
              props.IME ??
                props.name_sl ??
                props.SITE_NAME ??
                `EŠD ${esdId ?? idx + 1}`
            )
            const classified = classifyEvrdTierAndSeverity({
              tier: props.TIER ? String(props.TIER) : undefined,
              kind: props.ZVRST ? String(props.ZVRST) : undefined,
              nameSl,
            })

            return {
              externalId: String(f.id ?? esdId ?? `evrd-${idx + 1}`),
              source: "ZVKD",
              kind: "kulturna_dediscina",
              tier: classified.tier,
              esdId,
              nameSl,
              legalRef: props.AKTI
                ? String(props.AKTI)
                : "ZVKD-1 / eVRD (OPSI CC BY 4.0)",
              severity: classified.severity,
              geomGeoJson: f.geometry!,
              asOf,
            } satisfies ProtectionRegimeInput
          })
      } else {
        offlineFallback = true
      }
    } catch {
      offlineFallback = true
      opts.logger?.warn("eVRD/RNPD WFS unreachable, skipping remote fetch", {
        url,
      })
    }
  }

  let processed = 0
  for (const rec of records) {
    await opts.geoSql(
      `INSERT INTO cadastre.protection_regime (
         external_id, source, kind, tier, esd_id, name_sl, legal_ref, severity,
         geom, snapshot_id, as_of, updated_at
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8,
         ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON($9), 3794)),
         $10::uuid, $11::date, now()
       )
       ON CONFLICT (source, external_id) DO UPDATE SET
         kind = EXCLUDED.kind,
         tier = EXCLUDED.tier,
         esd_id = EXCLUDED.esd_id,
         name_sl = EXCLUDED.name_sl,
         legal_ref = EXCLUDED.legal_ref,
         severity = EXCLUDED.severity,
         geom = EXCLUDED.geom,
         snapshot_id = EXCLUDED.snapshot_id,
         as_of = EXCLUDED.as_of,
         updated_at = now()`,
      [
        rec.externalId,
        rec.source,
        rec.kind,
        rec.tier ?? null,
        rec.esdId ?? null,
        rec.nameSl,
        rec.legalRef ?? null,
        rec.severity,
        JSON.stringify(rec.geomGeoJson),
        snapshotId,
        rec.asOf ?? asOf,
      ]
    )
    processed += 1
  }

  let backfilled = 0
  if (opts.backfillExisting !== false) {
    const backfillRows = await opts.geoSql<{ count: number | string }>(
      `WITH inserted AS (
         INSERT INTO cadastre.protection_regime (
           external_id, source, kind, tier, esd_id, name_sl, legal_ref, severity,
           geom, snapshot_id, as_of, updated_at
         )
         SELECT
           'drsv-' || d.service_layer_key || '-' || d.parcel_eid,
           'DRSV',
           d.service_layer_key,
           COALESCE(d.hazard_class, 'obmocje'),
           NULL,
           COALESCE(d.label_sl, d.service_layer_key),
           'ZV-1 / DRSV',
           CASE WHEN COALESCE(d.hazard_class, '') ILIKE '%velika%' THEN 'blocking' ELSE 'caution' END,
           ST_Multi(d.geom),
           $1::uuid,
           $2::date,
           now()
         FROM cadastre.drsv_hazards_cache d
         WHERE d.geom IS NOT NULL
         ON CONFLICT (source, external_id) DO NOTHING
         RETURNING 1
       )
       SELECT COUNT(*)::int AS count FROM inserted`,
      [snapshotId, asOf]
    )
    backfilled = Number(backfillRows[0]?.count ?? 0)
  }

  await upsertDatasetSnapshot(opts.geoSql, {
    datasetKey: "evrd_rnpd",
    source: "MK eVRD / RNPD (OPSI CC BY 4.0)",
    asOf,
    cadenceDays: 30,
    rowCount: processed + backfilled,
    snapshotId,
  })

  return { processed, backfilled, offlineFallback }
}

/* -------------------------------------------------------------------------- */
/* S51.2.2 — GURS KN DELI_STAVB + PROSTORI Monthly Ingest                    */
/* -------------------------------------------------------------------------- */

export interface DeliStavbRoomInput {
  prostorId: string
  roomType: string
  roomLabelSl: string
  areaM2?: number | null
  isAncillary?: boolean
  floorLabel?: string | null
}

export interface DeliStavbUnitInput {
  eid: string
  koId: number
  stavbaId: number
  delStavbeId: number
  stavbaEid?: string | null
  idZnak?: string | null
  partType: string
  floor?: number | null
  floorLabel?: string | null
  areaNetM2?: number | null
  areaUsableM2?: number | null
  roomsCount?: number | null
  hasElevator?: boolean | null
  yearBuilt?: number | null
  renovationRoofYear?: number | null
  renovationFacadeYear?: number | null
  renovationWindowsYear?: number | null
  renovationInstallationsYear?: number | null
  geomGeoJson?: Record<string, unknown> | null
  rooms?: readonly DeliStavbRoomInput[]
}

export function evaluateProstoriCompleteness(
  rooms: readonly DeliStavbRoomInput[] | undefined,
  officialNetM2: number | null | undefined
): {
  completeness: "complete" | "partial" | "none"
  hasLumpedAncillary: boolean
} {
  if (!rooms || rooms.length === 0) {
    return { completeness: "none", hasLumpedAncillary: false }
  }
  const withArea = rooms.filter(
    (r) => typeof r.areaM2 === "number" && r.areaM2 > 0
  )
  const hasLumpedAncillary = rooms.some(
    (r) =>
      Boolean(r.isAncillary) &&
      (r.roomLabelSl.toLowerCase().includes("klet") ||
        r.roomLabelSl.toLowerCase().includes("balkon") ||
        r.roomLabelSl.toLowerCase().includes("shramba"))
  )
  if (withArea.length === 0) {
    return { completeness: "none", hasLumpedAncillary }
  }
  if (withArea.length < rooms.length) {
    return { completeness: "partial", hasLumpedAncillary }
  }
  if (typeof officialNetM2 === "number" && officialNetM2 > 0) {
    const sumRooms = withArea.reduce((acc, r) => acc + (r.areaM2 ?? 0), 0)
    if (
      Math.abs(sumRooms - officialNetM2) > Math.max(3, officialNetM2 * 0.25)
    ) {
      return { completeness: "partial", hasLumpedAncillary }
    }
  }

  return { completeness: "complete", hasLumpedAncillary }
}

export async function ingestDeliStavbAndProstori(opts: {
  geoSql: SqlExecutor
  units?: readonly DeliStavbUnitInput[]
  koIds?: readonly number[]
  wfsBaseUrl?: string
  asOf?: string
  snapshotId?: string
  fetchFn?: typeof fetch
  logger?: WorkerLoggerLike
}): Promise<{
  unitsProcessed: number
  roomsProcessed: number
  offlineFallback: boolean
}> {
  const snapshotId = opts.snapshotId ?? randomUUID()
  const asOf = opts.asOf ?? todayIsoDate()
  let units = [...(opts.units ?? [])]
  let offlineFallback = false

  if (units.length === 0) {
    const fetchImpl = opts.fetchFn ?? fetch
    const wfsBase = opts.wfsBaseUrl ?? DEFAULT_GURS_KN_WFS_URL
    const koFilter =
      opts.koIds && opts.koIds.length > 0
        ? `&CQL_FILTER=${encodeURIComponent(`KO_ID IN (${opts.koIds.join(",")})`)}`
        : ""
    const url =
      `${wfsBase}?service=WFS&version=2.0.0&request=GetFeature` +
      `&typeNames=${encodeURIComponent("SI.GURS.KN:DELI_STAVB")}${koFilter}&count=500&outputFormat=application/json`

    try {
      const res = await fetchImpl(url, {
        headers: { "user-agent": "geopodatki.si/1.1 (+https://geopodatki.si)" },
        signal: AbortSignal.timeout(15_000),
      })
      if (res.ok) {
        const json = (await res.json()) as {
          features?: {
            geometry?: Record<string, unknown>
            properties?: Record<string, unknown>
          }[]
        }
        units = (json.features ?? [])
          .map((f) => {
            const p = f.properties ?? {}
            const koId = parseOptionalInt(p.KO_ID)
            const stavbaId = parseOptionalInt(p.ST_STAVBE)
            const delStavbeId = parseOptionalInt(p.ST_DELA_STAVBE)
            const eid = String(
              p.EID_DEL_STAVBE ??
                (koId && stavbaId && delStavbeId
                  ? `${koId}-${stavbaId}-${delStavbeId}`
                  : "")
            )
            if (!eid || !koId || !stavbaId || !delStavbeId) return null

            return {
              eid,
              koId,
              stavbaId,
              delStavbeId,
              stavbaEid: p.EID_STAVBA
                ? String(p.EID_STAVBA)
                : `${koId}-${stavbaId}`,
              idZnak: p.ID_ZNAK
                ? String(p.ID_ZNAK)
                : `${koId}-${stavbaId}-${delStavbeId}`,
              partType: String(p.VRSTA_DELA_STAVBE ?? "stanovanje"),
              floor: parseOptionalInt(p.ST_NADSTROPJA),
              floorLabel: p.NADSTROPJE ? String(p.NADSTROPJE) : null,
              areaNetM2: parseOptionalNumber(p.NETO_TLORISNA_POVRSINA),
              areaUsableM2: parseOptionalNumber(p.UPORABNA_POVRSINA),
              yearBuilt: parseOptionalInt(p.LETO_IZGRADNJE),
              geomGeoJson: f.geometry ?? null,
            } satisfies DeliStavbUnitInput
          })
          .filter((u): u is NonNullable<typeof u> => u !== null)
      } else {
        offlineFallback = true
      }
    } catch {
      offlineFallback = true
      opts.logger?.warn("GURS DELI_STAVB WFS unreachable", { url })
    }
  }

  let unitsProcessed = 0
  let roomsProcessed = 0

  for (const unit of units) {
    const { completeness, hasLumpedAncillary } = evaluateProstoriCompleteness(
      unit.rooms,
      unit.areaNetM2
    )
    const roomsCount = unit.roomsCount ?? unit.rooms?.length ?? null

    await opts.geoSql(
      `INSERT INTO cadastre.deli_stavb (
         eid, ko_id, stavba_id, del_stavbe_id, stavba_eid, id_znak, part_type,
         floor, floor_label, area_net_m2, area_usable_m2, rooms_count,
         has_elevator, year_built, renovation_roof_year, renovation_facade_year,
         renovation_windows_year, renovation_installations_year,
         prostori_completeness, has_lumped_ancillary, geom, snapshot_id, updated_at
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7,
         $8, $9, $10, $11, $12,
         $13, $14, $15, $16, $17, $18,
         $19, $20,
         CASE WHEN $21::text IS NULL THEN NULL ELSE ST_SetSRID(ST_GeomFromGeoJSON($21), 3794) END,
         $22::uuid, now()
       )
       ON CONFLICT (eid) DO UPDATE SET
         stavba_eid = EXCLUDED.stavba_eid,
         id_znak = EXCLUDED.id_znak,
         part_type = EXCLUDED.part_type,
         floor = EXCLUDED.floor,
         floor_label = EXCLUDED.floor_label,
         area_net_m2 = EXCLUDED.area_net_m2,
         area_usable_m2 = EXCLUDED.area_usable_m2,
         rooms_count = EXCLUDED.rooms_count,
         has_elevator = EXCLUDED.has_elevator,
         year_built = EXCLUDED.year_built,
         renovation_roof_year = EXCLUDED.renovation_roof_year,
         renovation_facade_year = EXCLUDED.renovation_facade_year,
         renovation_windows_year = EXCLUDED.renovation_windows_year,
         renovation_installations_year = EXCLUDED.renovation_installations_year,
         prostori_completeness = EXCLUDED.prostori_completeness,
         has_lumped_ancillary = EXCLUDED.has_lumped_ancillary,
         geom = COALESCE(EXCLUDED.geom, cadastre.deli_stavb.geom),
         snapshot_id = EXCLUDED.snapshot_id,
         updated_at = now()`,
      [
        unit.eid,
        unit.koId,
        unit.stavbaId,
        unit.delStavbeId,
        unit.stavbaEid ?? null,
        unit.idZnak ?? null,
        unit.partType,
        unit.floor ?? null,
        unit.floorLabel ?? null,
        unit.areaNetM2 ?? null,
        unit.areaUsableM2 ?? null,
        roomsCount,
        unit.hasElevator ?? null,
        unit.yearBuilt ?? null,
        unit.renovationRoofYear ?? null,
        unit.renovationFacadeYear ?? null,
        unit.renovationWindowsYear ?? null,
        unit.renovationInstallationsYear ?? null,
        completeness,
        hasLumpedAncillary,
        unit.geomGeoJson ? JSON.stringify(unit.geomGeoJson) : null,
        snapshotId,
      ]
    )
    unitsProcessed += 1

    for (const room of unit.rooms ?? []) {
      await opts.geoSql(
        `INSERT INTO cadastre.prostori (
           del_stavbe_eid, prostor_id, room_type, room_label_sl,
           area_m2, is_ancillary, floor_label, snapshot_id, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::uuid, now())
         ON CONFLICT (del_stavbe_eid, prostor_id) DO UPDATE SET
           room_type = EXCLUDED.room_type,
           room_label_sl = EXCLUDED.room_label_sl,
           area_m2 = EXCLUDED.area_m2,
           is_ancillary = EXCLUDED.is_ancillary,
           floor_label = EXCLUDED.floor_label,
           snapshot_id = EXCLUDED.snapshot_id,
           updated_at = now()`,
        [
          unit.eid,
          room.prostorId,
          room.roomType,
          room.roomLabelSl,
          room.areaM2 ?? null,
          Boolean(room.isAncillary),
          room.floorLabel ?? unit.floorLabel ?? null,
          snapshotId,
        ]
      )
      roomsProcessed += 1
    }
  }

  await upsertDatasetSnapshot(opts.geoSql, {
    datasetKey: "deli_stavb",
    source: "GURS KN DELI_STAVB (CC BY 4.0)",
    asOf,
    cadenceDays: 30,
    rowCount: unitsProcessed,
    snapshotId,
  })
  await upsertDatasetSnapshot(opts.geoSql, {
    datasetKey: "prostori",
    source: "GURS KN PROSTORI (CC BY 4.0)",
    asOf,
    cadenceDays: 30,
    rowCount: roomsProcessed,
    snapshotId,
  })

  return { unitsProcessed, roomsProcessed, offlineFallback }
}

/* -------------------------------------------------------------------------- */
/* S51.2.3 — GURS ETN Sales & Rentals Quarterly Ingest                       */
/* -------------------------------------------------------------------------- */

export interface EtnTransactionInput {
  externalTxId: string
  txKind: "sale" | "rental"
  isMarket: boolean
  isSingleUnit: boolean
  isNonRelatedParty: boolean
  propertyType: string
  buildingType?: string | null
  statisticalDistrict?: string | null
  koId?: number | null
  yearBuilt?: number | null
  areaNetM2?: number | null
  areaUsableM2?: number | null
  amountEur: number
  hasBundledAncillary?: boolean
  ancillaryPriceEur?: number | null
  contractDate: string
  d96X: number
  d96Y: number
}

export function parseGursEtnCsv(
  csvText: string,
  txKind: "sale" | "rental"
): EtnTransactionInput[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  if (lines.length < 2) return []

  const sep = lines[0]!.includes(";") ? ";" : ","
  const headers = lines[0]!.split(sep).map((h) => h.trim().toLowerCase())
  const idx = (names: readonly string[]) =>
    headers.findIndex((h) => names.some((n) => h === n || h.includes(n)))

  const iId = idx(["id_posla", "external_tx_id", "tx_id"])
  const iMarket = idx(["trzna_vrednost", "is_market", "trznost"])
  const iSingle = idx(["en_del", "is_single_unit", "stevilo_delov"])
  const iRelated = idx(["nepovezani", "is_non_related_party", "povezane_osebe"])
  const iPropType = idx(["vrsta_nepremicnine", "property_type"])
  const iBldType = idx(["vrsta_stavbe", "building_type"])
  const iDistrict = idx(["statisticna_cetrt", "statistical_district", "obcina"])
  const iKo = idx(["ko_id", "sifra_ko"])
  const iYear = idx(["leto_izgradnje", "year_built"])
  const iNet = idx(["neto_povrsina", "area_net_m2", "prodana_povrsina"])
  const iUsable = idx(["uporabna_povrsina", "area_usable_m2"])
  const iAmount = idx([
    "pogodbena_cena",
    "price_eur",
    "najemnina",
    "rent_eur_month",
  ])
  const iAncillary = idx(["pridruzeni_deli", "has_bundled_ancillary"])
  const iAncPrice = idx(["cena_pridruzenih", "ancillary_price_eur"])
  const iDate = idx(["datum_sklenitve", "contract_date"])
  const iX = idx(["centroid_x", "d96_x", "e_d96"])
  const iY = idx(["centroid_y", "d96_y", "n_d96"])

  const out: EtnTransactionInput[] = []
  for (let r = 1; r < lines.length; r += 1) {
    const cols = lines[r]!.split(sep).map((c) => c.trim())
    const externalTxId = cols[iId === -1 ? 0 : iId] ?? ""
    const amountEur = parseOptionalNumber(cols[iAmount])
    const contractDate = cols[iDate] ?? ""
    const d96X = parseOptionalNumber(cols[iX])
    const d96Y = parseOptionalNumber(cols[iY])
    if (
      !externalTxId ||
      amountEur === null ||
      amountEur <= 0 ||
      !contractDate ||
      d96X === null ||
      d96Y === null
    ) {
      continue
    }

    const rawMarket = (cols[iMarket] ?? "1").toLowerCase()
    const isMarket =
      iMarket === -1 ||
      rawMarket === "1" ||
      rawMarket === "true" ||
      rawMarket === "da"
    const rawSingle = cols[iSingle] ?? "1"
    const isSingleUnit =
      iSingle === -1 ||
      rawSingle === "1" ||
      rawSingle.toLowerCase() === "true" ||
      rawSingle.toLowerCase() === "da"
    const rawRelated = (cols[iRelated] ?? "true").toLowerCase()
    const isNonRelatedParty =
      iRelated === -1 ||
      (rawRelated !== "false" &&
        rawRelated !== "0" &&
        rawRelated !== "povezana")

    out.push({
      externalTxId,
      txKind,
      isMarket,
      isSingleUnit,
      isNonRelatedParty,
      propertyType: cols[iPropType] || "stanovanje",
      buildingType: iBldType !== -1 ? cols[iBldType] || null : null,
      statisticalDistrict: iDistrict !== -1 ? cols[iDistrict] || null : null,
      koId: parseOptionalInt(cols[iKo]),
      yearBuilt: parseOptionalInt(cols[iYear]),
      areaNetM2: parseOptionalNumber(cols[iNet]),
      areaUsableM2: parseOptionalNumber(cols[iUsable]),
      amountEur,
      hasBundledAncillary:
        iAncillary !== -1 &&
        ["1", "true", "da"].includes((cols[iAncillary] ?? "").toLowerCase()),
      ancillaryPriceEur: parseOptionalNumber(cols[iAncPrice]),
      contractDate,
      d96X,
      d96Y,
    })
  }

  return out
}

export async function ingestGursEtnTransactions(opts: {
  geoSql: SqlExecutor
  records?: readonly EtnTransactionInput[]
  salesCsvText?: string
  rentalsCsvText?: string
  salesUrl?: string
  rentalsUrl?: string
  maxAgeMonths?: number
  asOf?: string
  snapshotId?: string
  fetchFn?: typeof fetch
  logger?: WorkerLoggerLike
}): Promise<{
  salesProcessed: number
  rentalsProcessed: number
  filteredOut: number
  offlineFallback: boolean
}> {
  const snapshotId = opts.snapshotId ?? randomUUID()
  const asOf = opts.asOf ?? todayIsoDate()
  const maxAgeMonths = opts.maxAgeMonths ?? 36
  const cutoffDate = new Date()
  cutoffDate.setMonth(cutoffDate.getMonth() - maxAgeMonths)
  const cutoffIso = cutoffDate.toISOString().slice(0, 10)

  const records: EtnTransactionInput[] = [...(opts.records ?? [])]
  let offlineFallback = false

  if (opts.salesCsvText) {
    records.push(...parseGursEtnCsv(opts.salesCsvText, "sale"))
  }
  if (opts.rentalsCsvText) {
    records.push(...parseGursEtnCsv(opts.rentalsCsvText, "rental"))
  }

  if (records.length === 0 && (opts.salesUrl || opts.rentalsUrl)) {
    const fetchImpl = opts.fetchFn ?? fetch
    for (const [url, kind] of [
      [opts.salesUrl, "sale"],
      [opts.rentalsUrl, "rental"],
    ] as const) {
      if (!url) continue
      try {
        const res = await fetchImpl(url, {
          headers: {
            "user-agent": "geopodatki.si/1.1 (+https://geopodatki.si)",
          },
          signal: AbortSignal.timeout(15_000),
        })
        if (res.ok) {
          records.push(...parseGursEtnCsv(await res.text(), kind))
        } else {
          offlineFallback = true
        }
      } catch {
        offlineFallback = true
        opts.logger?.warn("GURS ETN feed unreachable", { url, kind })
      }
    }
  }

  let salesProcessed = 0
  let rentalsProcessed = 0
  let filteredOut = 0

  for (const tx of records) {
    if (
      !tx.isMarket ||
      !tx.isSingleUnit ||
      !tx.isNonRelatedParty ||
      tx.contractDate < cutoffIso
    ) {
      filteredOut += 1
      continue
    }

    const areaForUnitPrice = tx.areaUsableM2 ?? tx.areaNetM2
    const netAmount =
      tx.hasBundledAncillary && tx.ancillaryPriceEur
        ? Math.max(1, tx.amountEur - tx.ancillaryPriceEur)
        : tx.amountEur
    const unitPrice =
      areaForUnitPrice && areaForUnitPrice > 0
        ? round2(netAmount / areaForUnitPrice)
        : null

    if (tx.txKind === "sale") {
      await opts.geoSql(
        `INSERT INTO cadastre.etn_sales (
           external_tx_id, is_market, is_single_unit, is_non_related_party,
           property_type, building_type, statistical_district, ko_id, year_built,
           area_net_m2, area_usable_m2, price_eur, price_eur_m2,
           has_bundled_ancillary, ancillary_price_eur, contract_date, geom,
           snapshot_id, updated_at
         ) VALUES (
           $1, true, true, true,
           $2, $3, $4, $5, $6,
           $7, $8, $9, $10,
           $11, $12, $13::date, ST_SetSRID(ST_MakePoint($14, $15), 3794),
           $16::uuid, now()
         )
         ON CONFLICT (external_tx_id) DO UPDATE SET
           price_eur = EXCLUDED.price_eur,
           price_eur_m2 = EXCLUDED.price_eur_m2,
           contract_date = EXCLUDED.contract_date,
           geom = EXCLUDED.geom,
           snapshot_id = EXCLUDED.snapshot_id,
           updated_at = now()`,
        [
          tx.externalTxId,
          tx.propertyType,
          tx.buildingType ?? null,
          tx.statisticalDistrict ?? null,
          tx.koId ?? null,
          tx.yearBuilt ?? null,
          tx.areaNetM2 ?? null,
          tx.areaUsableM2 ?? null,
          tx.amountEur,
          unitPrice,
          Boolean(tx.hasBundledAncillary),
          tx.ancillaryPriceEur ?? null,
          tx.contractDate,
          tx.d96X,
          tx.d96Y,
          snapshotId,
        ]
      )
      salesProcessed += 1
    } else {
      await opts.geoSql(
        `INSERT INTO cadastre.etn_rentals (
           external_tx_id, is_market, is_single_unit, is_non_related_party,
           property_type, building_type, statistical_district, ko_id, year_built,
           area_net_m2, area_usable_m2, rent_eur_month, rent_eur_m2_month,
           has_bundled_ancillary, contract_date, geom, snapshot_id, updated_at
         ) VALUES (
           $1, true, true, true,
           $2, $3, $4, $5, $6,
           $7, $8, $9, $10,
           $11, $12::date, ST_SetSRID(ST_MakePoint($13, $14), 3794),
           $15::uuid, now()
         )
         ON CONFLICT (external_tx_id) DO UPDATE SET
           rent_eur_month = EXCLUDED.rent_eur_month,
           rent_eur_m2_month = EXCLUDED.rent_eur_m2_month,
           contract_date = EXCLUDED.contract_date,
           geom = EXCLUDED.geom,
           snapshot_id = EXCLUDED.snapshot_id,
           updated_at = now()`,
        [
          tx.externalTxId,
          tx.propertyType,
          tx.buildingType ?? null,
          tx.statisticalDistrict ?? null,
          tx.koId ?? null,
          tx.yearBuilt ?? null,
          tx.areaNetM2 ?? null,
          tx.areaUsableM2 ?? null,
          tx.amountEur,
          unitPrice,
          Boolean(tx.hasBundledAncillary),
          tx.contractDate,
          tx.d96X,
          tx.d96Y,
          snapshotId,
        ]
      )
      rentalsProcessed += 1
    }
  }

  await upsertDatasetSnapshot(opts.geoSql, {
    datasetKey: "etn_sales",
    source: "GURS ETN Prodaja (CC BY 4.0)",
    asOf,
    cadenceDays: 90,
    rowCount: salesProcessed,
    snapshotId,
  })
  await upsertDatasetSnapshot(opts.geoSql, {
    datasetKey: "etn_rentals",
    source: "GURS ETN Najem (CC BY 4.0)",
    asOf,
    cadenceDays: 90,
    rowCount: rentalsProcessed,
    snapshotId,
  })

  return { salesProcessed, rentalsProcessed, filteredOut, offlineFallback }
}

/* -------------------------------------------------------------------------- */
/* S51.2.4 — GURS DMR Urban Terrain Precomputation                            */
/* -------------------------------------------------------------------------- */

export interface UrbanDmrSampleInput {
  parcelEid: string
  buildingEid?: string | null
  elevationM: number
  slopeDeg: number
  aspectDeg: number
  aspectLabel?: string | null
}

export function aspectDegToLabel(aspectDeg: number): string {
  const dirs = ["S", "SV", "V", "JV", "J", "JZ", "Z", "SZ"] as const
  const norm = ((aspectDeg % 360) + 360) % 360

  return dirs[Math.round(norm / 45) % 8] ?? "S"
}

export async function precomputeGursDmrUrbanTerrain(opts: {
  geoSql: SqlExecutor
  samples?: readonly UrbanDmrSampleInput[]
  municipalityCodes?: readonly string[]
  asOf?: string
  snapshotId?: string
  logger?: WorkerLoggerLike
}): Promise<{
  processed: number
  urbanMunicipalities: number
}> {
  const snapshotId = opts.snapshotId ?? randomUUID()
  const asOf = opts.asOf ?? todayIsoDate()
  const samples = opts.samples ?? []
  let processed = 0

  for (const s of samples) {
    const aspectLabel = s.aspectLabel ?? aspectDegToLabel(s.aspectDeg)
    await opts.geoSql(
      `INSERT INTO cadastre.parcel_terrain (
         parcel_eid, building_eid, elev_m, elevation_m, slope_deg,
         aspect, aspect_deg, source, snapshot_id, as_of, updated_at
       ) VALUES (
         $1, $2, $3, $3, $4,
         $5, $6, 'GURS_DMR', $7::uuid, $8::date, now()
       )
       ON CONFLICT (parcel_eid) DO UPDATE SET
         building_eid = COALESCE(EXCLUDED.building_eid, cadastre.parcel_terrain.building_eid),
         elev_m = EXCLUDED.elev_m,
         elevation_m = EXCLUDED.elevation_m,
         slope_deg = EXCLUDED.slope_deg,
         aspect = EXCLUDED.aspect,
         aspect_deg = EXCLUDED.aspect_deg,
         source = EXCLUDED.source,
         snapshot_id = EXCLUDED.snapshot_id,
         as_of = EXCLUDED.as_of,
         updated_at = now()`,
      [
        s.parcelEid,
        s.buildingEid ?? null,
        round2(s.elevationM),
        round2(s.slopeDeg),
        aspectLabel,
        round2(s.aspectDeg),
        snapshotId,
        asOf,
      ]
    )
    processed += 1
  }

  await upsertDatasetSnapshot(opts.geoSql, {
    datasetKey: "gurs_dmr",
    source: "GURS DMR1 (CC BY 4.0)",
    asOf,
    cadenceDays: 180,
    rowCount: processed,
    snapshotId,
  })

  const muniCount =
    opts.municipalityCodes?.length ?? URBAN_MUNICIPALITY_CODES.size

  return { processed, urbanMunicipalities: muniCount }
}

/* -------------------------------------------------------------------------- */
/* S51.2.5 — MOL + 12 Urban OPN EUP Geometry Hash Guard                       */
/* -------------------------------------------------------------------------- */

export interface OpnEupZoneHashRow {
  id: string
  municipality_code: string
  eup_code: string
  nrp_code: string
  geom_wkb_hex: string
  geom_sha256: string | null
}

export function computeGeometrySha256(geomSerialized: string): string {
  return createHash("sha256").update(geomSerialized.trim()).digest("hex")
}

export async function guardOpnEupGeometryHashes(opts: {
  geoSql: SqlExecutor
  municipalityCodes?: readonly string[]
  asOf?: string
  snapshotId?: string
  logger?: WorkerLoggerLike
}): Promise<{
  checked: number
  needsReviewCount: number
  driftedZones: { municipalityCode: string; eupCode: string; nrpCode: string }[]
}> {
  const snapshotId = opts.snapshotId ?? randomUUID()
  const asOf = opts.asOf ?? todayIsoDate()
  const targetMunis =
    opts.municipalityCodes && opts.municipalityCodes.length > 0
      ? [...opts.municipalityCodes]
      : [...URBAN_MUNICIPALITY_CODES]

  const rows = await opts.geoSql<OpnEupZoneHashRow>(
    `SELECT
       id::text AS id,
       municipality_code,
       eup_code,
       nrp_code,
       encode(ST_AsEWKB(ST_Normalize(geom)), 'hex') AS geom_wkb_hex,
       geom_sha256
     FROM cadastre.opn_eup_zones
     WHERE municipality_code = ANY($1::text[])`,
    [targetMunis]
  )

  const driftedZones: {
    municipalityCode: string
    eupCode: string
    nrpCode: string
  }[] = []

  for (const row of rows) {
    const newHash = computeGeometrySha256(row.geom_wkb_hex)
    const drifted = Boolean(row.geom_sha256 && row.geom_sha256 !== newHash)
    const nextStatus = drifted ? "needs_review" : "verified"

    if (drifted) {
      driftedZones.push({
        municipalityCode: row.municipality_code,
        eupCode: row.eup_code,
        nrpCode: row.nrp_code,
      })
      opts.logger?.warn("OPN EUP geometry drift detected", {
        municipalityCode: row.municipality_code,
        eupCode: row.eup_code,
        nrpCode: row.nrp_code,
      })
    }

    await opts.geoSql(
      `UPDATE cadastre.opn_eup_zones
       SET geom_sha256 = $2,
           status = $3,
           last_hash_checked_at = now()
       WHERE id = $1::uuid`,
      [row.id, newHash, nextStatus]
    )
  }

  // D14: every opn_eup ingest / snapshot refresh invalidates the computed
  // Deep-OPN cache (`opn.parcel_eligibility` is a cache, not a fact), so the
  // Map / /analiza / checkout / export-pdf surfaces recompute against the new
  // polygons instead of reading the stale 24h rows.
  await opts.geoSql(`DELETE FROM opn.parcel_eligibility`)

  await upsertDatasetSnapshot(opts.geoSql, {
    datasetKey: "opn_eup",
    source: "MOL + 12 Mestnih občin OPN EUP",
    asOf,
    cadenceDays: 30,
    rowCount: rows.length,
    snapshotId,
  })

  return {
    checked: rows.length,
    needsReviewCount: driftedZones.length,
    driftedZones,
  }
}
