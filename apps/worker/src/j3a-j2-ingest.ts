import fs from "node:fs"
import path from "node:path"

import type { SqlExecutor } from "@itservant/core/worker"

import {
  executeFailClosedPipelineRun,
  type PipelineRunResult,
} from "./s51-etl-ingest.js"
import type { WorkerLoggerLike } from "./wave-b-ingest.js"

export const UPSERT_BATCH_SIZE = 500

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
  "STAVBA",
  "DEL_STAVBE",
  "STA_PAR",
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
  if (!cleaned || cleaned === "00000000" || cleaned === "0000-00-00") {
    return null
  }
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(cleaned)
  if (isoMatch) {
    if (isoMatch[2] === "00" || isoMatch[3] === "00") return null

    return cleaned
  }
  if (!/^\d{8}$/.test(cleaned)) {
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
 * Matches only the exact table names (`PARCELA`, `PARC_ENOTA`,
 * `DEL_STAVBE_ENOTA`, `SIF_MODEL`) with optional `EV_SLO_EVIDENCA_VREDNOTENJA_`
 * prefix and trailing `_YYYYMMDD` date suffix. Explicitly rejects `po_*`
 * (e.g. `po_parc_enota`) and personal/ownership CSVs.
 */
export function classifyEv361Entry(fileName: string): Ev361AllowedTable | null {
  const base = fileName.replace(/^.*\//, "").replace(/\.csv$/i, "")
  if (EV361_FORBIDDEN_TABLES_RE.test(base)) {
    return null
  }
  const normalized = base.replace(/^EV_SLO_EVIDENCA_VREDNOTENJA_/i, "")
  const tablePart = normalized.replace(/_\d{8}$/, "").toUpperCase()
  if (tablePart.startsWith("PO_")) {
    return null
  }
  switch (tablePart) {
    case "DEL_STAVBE_ENOTA":
      return "DEL_STAVBE_ENOTA"
    case "DEL_STAVBE":
      return "DEL_STAVBE"
    case "PARC_ENOTA":
      return "PARC_ENOTA"
    case "SIF_MODEL":
      return "SIF_MODEL"
    case "STA_PAR":
      return "STA_PAR"
    case "STAVBA":
      return "STAVBA"
    case "PARCELA":
      return "PARCELA"

    default:
      return null
  }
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

export interface Ev361StavbaRow {
  eidStavba: string
  koSifko: number | null
  stevSt: number | null
  stEtaz: number | null
  letoIzgSta: number | null
  letoObnStrehe: number | null
  letoObnFasade: number | null
  stStanovanj: number | null
  povStavbe: number | null
  zpsStavba: number | null
}

export interface Ev361DelStavbeRow {
  eidDelStavbe: string
  eidStavba: string
  stevDst: number | null
  stevStan: number | null
  stNadstropja: number | null
  povrsina: number | null
  uporPov: number | null
  imaDvigalo: boolean | null
  letoObnOken: number | null
  letoObnInst: number | null
}

export interface Ev361StaParRow {
  eidStavba: string
  eidParcela: string
  povrsinaZps: number | null
}

export interface Ev361DelStavbeEnotaRow {
  eidDelStavbe: string
  idModel: string
  raven: string | null
  vpliv: string | null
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

export interface DbfFieldDescriptor {
  name: string
  type: string
  length: number
  offset: number
}

export interface DbfHeader {
  numRecords: number
  headerLength: number
  recordLength: number
  fields: DbfFieldDescriptor[]
}

/**
 * Parses a dBase III+ (`.dbf`) file header buffer into field descriptors.
 */
export function parseDbfHeader(headerBuf: Buffer): DbfHeader {
  const numRecords = headerBuf.readUInt32LE(4)
  const headerLength = headerBuf.readUInt16LE(8)
  const recordLength = headerBuf.readUInt16LE(10)
  const fields: DbfFieldDescriptor[] = []
  let offset = 1 // Byte 0 of each record is the deletion flag.

  for (let pos = 32; pos + 32 <= headerLength; pos += 32) {
    if (headerBuf[pos] === 0x0d) break
    const rawName = headerBuf.subarray(pos, pos + 11).toString("ascii")
    const nulIdx = rawName.indexOf("\0")
    const name = (nulIdx === -1 ? rawName : rawName.slice(0, nulIdx)).trim()
    const type = String.fromCodePoint(headerBuf[pos + 11] ?? 0x43)
    const length = headerBuf[pos + 16] ?? 0
    if (name.length > 0 && length > 0) {
      fields.push({ name, type, length, offset })
    }
    offset += length
  }

  return { numRecords, headerLength, recordLength, fields }
}

function signedRingArea(ring: readonly [number, number][]): number {
  let sum = 0
  for (let i = 0; i < ring.length - 1; i += 1) {
    const a = ring[i]
    const b = ring[i + 1]
    if (!a || !b) continue
    sum += (b[0] - a[0]) * (b[1] + a[1])
  }

  // Positive sum corresponds to clockwise (exterior ring in SHP spec).
  return sum
}

function formatRing(ring: readonly [number, number][]): string {
  return ring.map(([x, y]) => `${String(x)} ${String(y)}`).join(", ")
}

function extractShpRing(
  buf: Buffer,
  pointsOffset: number,
  start: number,
  end: number
): [number, number][] | null {
  const ring: [number, number][] = []
  for (let idx = start; idx < end; idx += 1) {
    const off = pointsOffset + idx * 16
    const x = buf.readDoubleLE(off)
    const y = buf.readDoubleLE(off + 8)
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue
    ring.push([x, y])
  }
  if (ring.length < 3) return null
  const first = ring[0]
  const last = ring.at(-1)
  if (first && last && (first[0] !== last[0] || first[1] !== last[1])) {
    ring.push([first[0], first[1]])
  }

  return ring.length >= 4 ? ring : null
}

/**
 * Converts a single ESRI Shapefile polygon record payload (shape types
 * 5 = Polygon, 15 = PolygonZ, 25 = PolygonM) into a `MULTIPOLYGON` WKT string.
 */
export function parseShpPolygonToWkt(buf: Buffer): string | null {
  if (buf.length < 44) return null
  const shapeType = buf.readInt32LE(0)
  if (shapeType !== 5 && shapeType !== 15 && shapeType !== 25) return null

  const numParts = buf.readInt32LE(36)
  const numPoints = buf.readInt32LE(40)
  if (numParts <= 0 || numPoints < 4) return null

  const partsOffset = 44
  const pointsOffset = partsOffset + numParts * 4
  if (pointsOffset + numPoints * 16 > buf.length) return null

  const partStarts: number[] = []
  for (let i = 0; i < numParts; i += 1) {
    partStarts.push(buf.readInt32LE(partsOffset + i * 4))
  }

  const rings: [number, number][][] = []
  for (let p = 0; p < numParts; p += 1) {
    const start = partStarts[p] ?? 0
    const end = p + 1 < numParts ? (partStarts[p + 1] ?? numPoints) : numPoints
    const ring = extractShpRing(buf, pointsOffset, start, end)
    if (ring) rings.push(ring)
  }

  if (rings.length === 0) return null

  const polygons: [number, number][][][] = []
  for (const ring of rings) {
    const area = signedRingArea(ring)
    if (area >= 0 || polygons.length === 0) {
      polygons.push([ring])
    } else {
      const current = polygons.at(-1)
      if (current) current.push(ring)
    }
  }

  const polyWkts = polygons.map(
    (poly) => `(${poly.map((r) => `(${formatRing(r)})`).join(", ")})`
  )

  return `MULTIPOLYGON(${polyWkts.join(", ")})`
}

function createDbfTextDecoder(shpPath: string): TextDecoder {
  const cpgPath = shpPath.replace(/\.shp$/i, ".cpg")
  if (fs.existsSync(cpgPath)) {
    const enc = fs.readFileSync(cpgPath, "utf8").trim().toLowerCase()
    if (
      enc.includes("1250") ||
      enc.includes("latin-2") ||
      enc.includes("8859-2")
    ) {
      return new TextDecoder("windows-1250")
    }
  }

  return new TextDecoder("utf-8")
}

/**
 * Streams `.shp` + `.dbf` records pair-by-pair from disk without loading the
 * entire shapefile into memory.
 */
export async function readShapefileRecords(
  shpPath: string,
  dbfPath: string,
  onRecord: (
    props: Record<string, string>,
    geomWkt: string
  ) => void | Promise<void>
): Promise<number> {
  const decoder = createDbfTextDecoder(shpPath)
  const shpFd = fs.openSync(shpPath, "r")
  const dbfFd = fs.openSync(dbfPath, "r")
  let yielded = 0

  try {
    const dbfPrefix = Buffer.alloc(12)
    fs.readSync(dbfFd, dbfPrefix, 0, 12, 0)
    const headerLength = dbfPrefix.readUInt16LE(8)
    const dbfHeaderBuf = Buffer.alloc(headerLength)
    fs.readSync(dbfFd, dbfHeaderBuf, 0, headerLength, 0)
    const dbfHeader = parseDbfHeader(dbfHeaderBuf)

    const dbfRecBuf = Buffer.alloc(dbfHeader.recordLength)
    const recHeaderBuf = Buffer.alloc(8)
    let shpPos = 100 // Skip 100-byte SHP main file header.
    const shpSize = fs.fstatSync(shpFd).size

    for (let i = 0; i < dbfHeader.numRecords; i += 1) {
      if (shpPos + 8 > shpSize) break
      const hdrRead = fs.readSync(shpFd, recHeaderBuf, 0, 8, shpPos)
      if (hdrRead < 8) break
      const contentBytes = recHeaderBuf.readInt32BE(4) * 2
      shpPos += 8
      if (contentBytes <= 0 || shpPos + contentBytes > shpSize) break

      const dbfPos = dbfHeader.headerLength + i * dbfHeader.recordLength
      const dbfRead = fs.readSync(
        dbfFd,
        dbfRecBuf,
        0,
        dbfHeader.recordLength,
        dbfPos
      )
      if (dbfRead < dbfHeader.recordLength) break

      const deleted = dbfRecBuf[0] === 0x2a
      const shpContent = Buffer.alloc(contentBytes)
      fs.readSync(shpFd, shpContent, 0, contentBytes, shpPos)
      shpPos += contentBytes

      if (deleted) continue
      const geomWkt = parseShpPolygonToWkt(shpContent)
      if (!geomWkt) continue

      const props: Record<string, string> = {}
      for (const field of dbfHeader.fields) {
        const rawSlice = dbfRecBuf.subarray(
          field.offset,
          field.offset + field.length
        )
        props[field.name] = decoder.decode(rawSlice)
      }

      await onRecord(props, geomWkt)
      yielded += 1
    }
  } finally {
    fs.closeSync(shpFd)
    fs.closeSync(dbfFd)
  }

  return yielded
}

/**
 * Parses a localized numeric string (accepts both `.` and Slovenian `,`).
 */
export function parseLocaleNumber(
  raw: string | null | undefined
): number | null {
  const cleaned = sanitizeDbfString(raw)
  if (!cleaned || /^\*+$/.test(cleaned)) return null
  const normalized = cleaned.includes(",")
    ? cleaned.replaceAll(".", "").replace(",", ".")
    : cleaned
  const num = Number(normalized)

  return Number.isFinite(num) ? num : null
}

/**
 * Normalizes a CSV header token by stripping UTF-8 BOM, trimming, uppercasing.
 */
export function normalizeEvHeader(raw: string): string {
  return raw
    .replace(/^\u{FEFF}/u, "")
    .trim()
    .toUpperCase()
}

/**
 * Detects CSV delimiter (`;`, `,`, or `\t`) from the header line.
 */
export function detectCsvDelimiter(headerLine: string): string {
  const clean = headerLine.replace(/^\u{FEFF}/u, "")
  const semicolons = (clean.match(/;/g) ?? []).length
  const commas = (clean.match(/,/g) ?? []).length
  const tabs = (clean.match(/\t/g) ?? []).length
  if (semicolons >= commas && semicolons >= tabs && semicolons > 0) return ";"
  if (tabs > commas && tabs > 0) return "\t"

  return ","
}

/**
 * Quote-aware single-line RFC 4180 CSV parser.
 */
export function parseCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = []
  let current = ""
  let inQuotes = false

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"'
          i += 1
        } else {
          inQuotes = false
        }
      } else {
        current += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === delimiter) {
      out.push(current)
      current = ""
    } else if (ch !== "\r") {
      current += ch
    }
  }
  out.push(current)

  return out
}

function getHeaderField(
  indexMap: ReadonlyMap<string, number>,
  values: readonly string[],
  candidates: readonly string[]
): string | null {
  for (const name of candidates) {
    const idx = indexMap.get(name)
    if (idx !== undefined && idx < values.length) {
      const val = values[idx]
      if (val !== undefined) return val
    }
  }

  return null
}

/**
 * Builds a case-insensitive header index map from a raw CSV header row.
 */
export function buildCsvHeaderIndex(
  headerValues: readonly string[]
): Map<string, number> {
  const map = new Map<string, number>()
  for (const [idx, raw] of headerValues.entries()) {
    const key = normalizeEvHeader(raw)
    if (key) map.set(key, idx)
  }

  return map
}

export function mapEv361ParcelCsvRow(
  headerIndex: ReadonlyMap<string, number>,
  values: readonly string[]
): Ev361ParcelRow | null {
  const eid = sanitizeDbfString(
    getHeaderField(headerIndex, values, ["EID_PARCELA", "EID"])
  )
  if (!eid) return null

  return {
    eidParcela: eid,
    koSifko: parseDbfNullableInt(
      getHeaderField(headerIndex, values, ["KO_SIFKO", "KO_ID", "SIFRA_KO"])
    ),
    parcela: sanitizeDbfString(
      getHeaderField(headerIndex, values, [
        "PARCELA",
        "ST_PARCELE",
        "PARCELNA_ST",
      ])
    ),
    povrsinaM2: parseLocaleNumber(
      getHeaderField(headerIndex, values, ["POVRSINA", "POVRSINA_M2"])
    ),
  }
}

export function mapEv361ParcEnotaCsvRow(
  headerIndex: ReadonlyMap<string, number>,
  values: readonly string[]
): Ev361ParcEnotaRow | null {
  const eid = sanitizeDbfString(
    getHeaderField(headerIndex, values, ["EID_PARCELA", "EID"])
  )
  const idParcEnota = sanitizeDbfString(
    getHeaderField(headerIndex, values, ["ID_PARC_ENOTA", "ID_ENOTE", "ID"])
  )
  if (!eid || !idParcEnota) return null

  return {
    idParcEnota,
    eidParcela: eid,
    idModel:
      sanitizeDbfString(
        getHeaderField(headerIndex, values, [
          "ID_MODEL",
          "MODEL",
          "MODEL_CODE",
          "OZNAKA_MODEL",
        ])
      ) ?? "UNKNOWN",
    delezPovrsine: parseLocaleNumber(
      getHeaderField(headerIndex, values, [
        "DELEZ_POVRSINE",
        "DELEZ",
        "DELEZ_POV",
      ])
    ),
    raven: sanitizeDbfString(
      getHeaderField(headerIndex, values, ["RAVEN", "VREDNOSTNA_RAVEN", "VR"])
    ),
    posplosenaVrednost: parseLocaleNumber(
      getHeaderField(headerIndex, values, [
        "POSPLOSENA_VREDNOST",
        "VREDNOST",
        "POSP_VREDNOST",
      ])
    ),
  }
}

export function mapKn155Feature(
  props: Record<string, string>,
  geomWkt: string
): Kn155Record | null {
  const eidOmejit = sanitizeDbfString(props.EID_OMEJIT ?? props.EID)
  if (!eidOmejit) return null
  // Explicitly sanitize OPOMBA (may contain embedded NUL bytes) and coerce PA_ID stars.
  void sanitizeDbfString(props.OPOMBA)
  void parseDbfNullableInt(props.PA_ID)

  return {
    eidOmejit,
    vrstaId: parseDbfNullableInt(props.VRSTA_ID),
    virOmejit: parseDbfNullableInt(props.VIR_OMEJIT),
    obId: parseDbfNullableBigIntString(props.OB_ID ?? props.OB_MID),
    stAkta: sanitizeDbfString(props.ST_AKTA),
    opisUrl: sanitizeDbfString(props.OPIS_URL),
    veljavnostOd: parseDbfDate(props.VELJAVNOST ?? props.VELJA_OD),
    veljavnostDo: parseDbfDate(props.VELJAVNOS1 ?? props.VELJA_DO),
    datumSpre: parseDbfDate(props.DATUM_SPRE),
    datumObja: parseDbfDate(props.DATUM_OBJA),
    datumZkn: parseDbfDate(props.DATUM_ZKN),
    datumSys: parseDbfDate(props.DATUM_SYS),
    naslovObc: sanitizeDbfString(props.NASLOV_OBC),
    geomWkt,
  }
}

export function mapKn156Feature(
  props: Record<string, string>,
  geomWkt: string
): Kn156Record | null {
  const posebniReId = parseDbfNullableBigIntString(
    props.POSEBNI_RE ?? props.POSEBNI_RE_ID ?? props.ID
  )
  if (!posebniReId) return null
  // Preserve MASKA_OOM verbatim (only strip NUL bytes and trailing DBF space padding).
  const maskaOom = (props.MASKA_OOM ?? "").replaceAll("\0", "").trimEnd()

  return {
    posebniReId,
    vodovarstvId: parseDbfNullableBigIntString(props.VODOVARSTV),
    gozdniRezId: parseDbfNullableBigIntString(props.GOZDNI_REZ),
    varovalniId: parseDbfNullableBigIntString(props.VAROVALNI_),
    zaprtiGozId: parseDbfNullableBigIntString(props.ZAPRTI_GOZ),
    maskaOom,
    datumSys: parseDbfDate(props.DATUM_SYS),
    geomWkt,
  }
}

export function mapKn124Feature(
  props: Record<string, string>,
  geomWkt: string
): Kn124Record | null {
  const eidBonite = sanitizeDbfString(props.EID_BONITE ?? props.EID)
  const boniteta = parseDbfNullableInt(props.BONITETA)
  if (!eidBonite || boniteta === null) return null

  return {
    eidBonite,
    boniteta,
    povrsinaM2: parseLocaleNumber(props.POVRSINA ?? props.POVRSINA_M),
    tockeKlim: parseDbfNullableInt(props.TOCKE_KLIM),
    tockePose: parseDbfNullableInt(props.TOCKE_POSE),
    tockeReli: parseDbfNullableInt(props.TOCKE_RELI),
    tockeTla: parseDbfNullableInt(props.TOCKE_TLA),
    datumSys: parseDbfDate(props.DATUM_SYS),
    geomWkt,
  }
}

/**
 * Extracts the EMV 128 model code (e.g. `STA`, `HIS`, `PPL`) from a shapefile path.
 */
export function extractEmv128ModelCode(shpPath: string): string {
  const base = path.basename(shpPath, path.extname(shpPath)).toUpperCase()
  const match =
    /_([A-Z]{2,4})(?:_\d{8})?$/.exec(base) ?? /([A-Z]{2,4})/.exec(base)

  return match?.[1] ?? base.slice(0, 10)
}

export function mapEmv128Feature(
  props: Record<string, string>,
  geomWkt: string,
  modelCodeFromFile: string,
  refDate: string = EMV_128_REF_DATE
): Emv128Record | null {
  const modelCode =
    sanitizeDbfString(props.MODEL ?? props.OZNAKA_MOD ?? props.ID_MODEL) ??
    modelCodeFromFile
  const zoneId = parseDbfNullableBigIntString(
    props.ID_OBMOCJA ?? props.OBMOCJE_ID ?? props.EID_OBMOCJ ?? props.ID
  )
  if (!zoneId) return null

  const zoneName =
    sanitizeDbfString(props.IME_OBMOCJ ?? props.NAZIV ?? props.IME) ?? zoneId
  const valueLevel =
    parseDbfNullableInt(
      props.ST_RAVNI ??
        props.VREDNOSTNA ??
        props.RAVEN ??
        props.VRED_RAVEN ??
        props.LEVEL
    ) ?? 0
  const validFrom = parseDbfDate(
    props.DAT_VELJ ?? props.VELJAVNOST ?? props.VELJA_OD ?? props.DATUM_OD
  )

  return {
    modelCode,
    zoneId,
    zoneName,
    valueLevel,
    validFrom,
    refDate,
    geomWkt,
  }
}

async function runBatchedUpsert<T>(
  items: readonly T[],
  batchSize: number,
  runBatch: (slice: readonly T[]) => Promise<void>
): Promise<void> {
  for (let i = 0; i < items.length; i += batchSize) {
    const slice = items.slice(i, i + batchSize)
    if (slice.length > 0) {
      await runBatch(slice)
    }
  }
}

export async function ingestKn155SubdivisionConsentZones(
  geoSql: SqlExecutor,
  opts: {
    records: readonly Kn155Record[]
    datumStanja?: string | null
    logger?: WorkerLoggerLike
    batchSize?: number
  }
): Promise<PipelineRunResult> {
  const batchSize = opts.batchSize ?? UPSERT_BATCH_SIZE

  return executeFailClosedPipelineRun(geoSql, {
    datasetKey: "KN_155_OMEJITVE",
    sourceRegister: "GURS_KN_155",
    datumStanja: opts.datumStanja ?? null,
    stage: async () => ({
      rowCount: opts.records.length,
      datumStanja: opts.datumStanja ?? null,
    }),
    swap: async (runId) => {
      await runBatchedUpsert(opts.records, batchSize, async (batch) => {
        const params: unknown[] = []
        const valuesSql = batch
          .map((r) => {
            const base = params.length
            params.push(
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
              runId
            )

            return `($${String(base + 1)}, $${String(base + 2)}, $${String(base + 3)}, $${String(base + 4)}::bigint, $${String(base + 5)}, $${String(base + 6)}, $${String(base + 7)}::date, $${String(base + 8)}::date, $${String(base + 9)}::date, $${String(base + 10)}::date, $${String(base + 11)}::date, $${String(base + 12)}::date, $${String(base + 13)}, ST_Multi(ST_GeomFromText($${String(base + 14)}, 3794)), $${String(base + 15)}::date, $${String(base + 16)}::uuid)`
          })
          .join(", ")

        await geoSql(
          `INSERT INTO cadastre.kn_subdivision_consent_zones (
             eid_omejit, vrsta_id, vir_omejit, ob_id, st_akta, opis_url,
             veljavnost_od, veljavnost_do, datum_spre, datum_obja, datum_zkn,
             datum_sys, naslov_obc, geom, datum_stanja, pipeline_run_id
           ) VALUES ${valuesSql}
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
          params
        )
      })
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
    batchSize?: number
  }
): Promise<PipelineRunResult> {
  const batchSize = opts.batchSize ?? UPSERT_BATCH_SIZE

  return executeFailClosedPipelineRun(geoSql, {
    datasetKey: "KN_156_POS_REZIMI",
    sourceRegister: "GURS_KN_156",
    datumStanja: opts.datumStanja ?? null,
    stage: async () => ({
      rowCount: opts.records.length,
      datumStanja: opts.datumStanja ?? null,
    }),
    swap: async (runId) => {
      await runBatchedUpsert(opts.records, batchSize, async (batch) => {
        const params: unknown[] = []
        const valuesSql = batch
          .map((r) => {
            const base = params.length
            params.push(
              r.posebniReId,
              r.vodovarstvId,
              r.gozdniRezId,
              r.varovalniId,
              r.zaprtiGozId,
              r.maskaOom,
              r.datumSys,
              r.geomWkt,
              opts.datumStanja ?? null,
              runId
            )

            return `($${String(base + 1)}::bigint, $${String(base + 2)}::bigint, $${String(base + 3)}::bigint, $${String(base + 4)}::bigint, $${String(base + 5)}::bigint, $${String(base + 6)}, $${String(base + 7)}::date, ST_Multi(ST_GeomFromText($${String(base + 8)}, 3794)), $${String(base + 9)}::date, $${String(base + 10)}::uuid)`
          })
          .join(", ")

        await geoSql(
          `INSERT INTO cadastre.kn_regime_zones (
             posebni_re_id, vodovarstv_id, gozdni_rez_id, varovalni_id,
             zaprti_goz_id, maska_oom, datum_sys, geom, datum_stanja, pipeline_run_id
           ) VALUES ${valuesSql}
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
          params
        )
      })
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
    batchSize?: number
  }
): Promise<PipelineRunResult> {
  const batchSize = opts.batchSize ?? UPSERT_BATCH_SIZE

  return executeFailClosedPipelineRun(geoSql, {
    datasetKey: "KN_124_BONITETE",
    sourceRegister: "GURS_KN_124",
    datumStanja: opts.datumStanja ?? null,
    stage: async () => ({
      rowCount: opts.records.length,
      datumStanja: opts.datumStanja ?? null,
    }),
    swap: async (runId) => {
      await runBatchedUpsert(opts.records, batchSize, async (batch) => {
        const params: unknown[] = []
        const valuesSql = batch
          .map((r) => {
            const base = params.length
            params.push(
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
              runId
            )

            return `($${String(base + 1)}, $${String(base + 2)}, $${String(base + 3)}, $${String(base + 4)}, $${String(base + 5)}, $${String(base + 6)}, $${String(base + 7)}, $${String(base + 8)}::date, ST_Multi(ST_GeomFromText($${String(base + 9)}, 3794)), $${String(base + 10)}::date, $${String(base + 11)}::uuid)`
          })
          .join(", ")

        await geoSql(
          `INSERT INTO cadastre.kn_boniteta (
             eid_bonite, boniteta, povrsina_m2, tocke_klim, tocke_pose,
             tocke_reli, tocke_tla, datum_sys, geom, datum_stanja, pipeline_run_id
           ) VALUES ${valuesSql}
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
          params
        )
      })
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
    batchSize?: number
  }
): Promise<PipelineRunResult> {
  const batchSize = opts.batchSize ?? UPSERT_BATCH_SIZE

  return executeFailClosedPipelineRun(geoSql, {
    datasetKey: "EMV_128_ZONES",
    sourceRegister: "GURS_EMV_128",
    datumStanja: opts.datumStanja ?? EMV_128_REF_DATE,
    stage: async () => ({
      rowCount: opts.records.length,
      datumStanja: opts.datumStanja ?? EMV_128_REF_DATE,
    }),
    swap: async (runId) => {
      await runBatchedUpsert(opts.records, batchSize, async (batch) => {
        const params: unknown[] = []
        const valuesSql = batch
          .map((r) => {
            const base = params.length
            params.push(
              r.modelCode,
              r.zoneId,
              r.zoneName,
              r.valueLevel,
              r.validFrom,
              r.refDate,
              r.geomWkt,
              opts.datumStanja ?? EMV_128_REF_DATE,
              runId
            )

            return `($${String(base + 1)}, $${String(base + 2)}::bigint, $${String(base + 3)}, $${String(base + 4)}, $${String(base + 5)}::date, $${String(base + 6)}::date, ST_Multi(ST_GeomFromText($${String(base + 7)}, 3794)), $${String(base + 8)}::date, $${String(base + 9)}::uuid)`
          })
          .join(", ")

        await geoSql(
          `INSERT INTO cadastre.emv_zones (
             model_code, zone_id, zone_name, value_level, valid_from, ref_date,
             geom, datum_stanja, pipeline_run_id
           ) VALUES ${valuesSql}
           ON CONFLICT (model_code, zone_id, ref_date) DO UPDATE SET
             zone_name = EXCLUDED.zone_name,
             value_level = EXCLUDED.value_level,
             valid_from = EXCLUDED.valid_from,
             geom = EXCLUDED.geom,
             datum_stanja = EXCLUDED.datum_stanja,
             pipeline_run_id = EXCLUDED.pipeline_run_id`,
          params
        )
      })
      opts.logger?.info("Swapped EMV 128 valuation zones", {
        runId,
        count: opts.records.length,
      })
    },
  })
}

export const EV361_STAGE_BATCH_SIZE = 2000

/**
 * Bounded async batch accumulator: pushes items and flushes/clears the buffer
 * immediately whenever `batchSize` is reached so JS heap usage stays flat even
 * for multi-million-row CSV streams.
 */
export interface AsyncBatchFlusher<T> {
  push: (item: T) => Promise<void>
  flush: () => Promise<void>
  totalFlushed: () => number
}

export function createAsyncBatchFlusher<T>(
  batchSize: number,
  onFlush: (batch: readonly T[]) => Promise<void>
): AsyncBatchFlusher<T> {
  let buffer: T[] = []
  let flushed = 0

  const flush = async (): Promise<void> => {
    if (buffer.length === 0) return
    const batch = buffer
    buffer = []
    await onFlush(batch)
    flushed += batch.length
  }

  return {
    push: async (item: T) => {
      buffer.push(item)
      if (buffer.length >= batchSize) {
        await flush()
      }
    },
    flush,
    totalFlushed: () => flushed,
  }
}

export function mapEv361StavbaCsvRow(
  headerIndex: ReadonlyMap<string, number>,
  values: readonly string[]
): Ev361StavbaRow | null {
  const eidStavba = sanitizeDbfString(
    getHeaderField(headerIndex, values, ["EID_STAVBA"])
  )
  if (!eidStavba) return null

  return {
    eidStavba,
    koSifko: parseDbfNullableInt(
      getHeaderField(headerIndex, values, ["KO_SIFKO", "KO_ID"])
    ),
    stevSt: parseDbfNullableInt(
      getHeaderField(headerIndex, values, ["STEV_ST"])
    ),
    stEtaz: parseDbfNullableInt(
      getHeaderField(headerIndex, values, ["ST_ETAZ"])
    ),
    letoIzgSta: parseDbfNullableInt(
      getHeaderField(headerIndex, values, ["LETO_IZG_STA"])
    ),
    letoObnStrehe: parseDbfNullableInt(
      getHeaderField(headerIndex, values, ["LETO_OBN_STREHE"])
    ),
    letoObnFasade: parseDbfNullableInt(
      getHeaderField(headerIndex, values, ["LETO_OBN_FASADE"])
    ),
    stStanovanj: parseDbfNullableInt(
      getHeaderField(headerIndex, values, ["ST_STANOVANJ"])
    ),
    povStavbe: parseLocaleNumber(
      getHeaderField(headerIndex, values, ["POV_STAVBE"])
    ),
    zpsStavba: parseLocaleNumber(
      getHeaderField(headerIndex, values, ["ZPS_STAVBA"])
    ),
  }
}

export function mapEv361DelStavbeCsvRow(
  headerIndex: ReadonlyMap<string, number>,
  values: readonly string[]
): Ev361DelStavbeRow | null {
  const eidDelStavbe = sanitizeDbfString(
    getHeaderField(headerIndex, values, ["EID_DEL_STAVBE"])
  )
  const eidStavba = sanitizeDbfString(
    getHeaderField(headerIndex, values, ["EID_STAVBA"])
  )
  if (!eidDelStavbe || !eidStavba) return null

  const dvigaloRaw = sanitizeDbfString(
    getHeaderField(headerIndex, values, ["IMA_DVIGALO_DN"])
  )

  return {
    eidDelStavbe,
    eidStavba,
    stevDst: parseDbfNullableInt(
      getHeaderField(headerIndex, values, ["STEV_DST"])
    ),
    stevStan: parseDbfNullableInt(
      getHeaderField(headerIndex, values, ["STEV_STAN"])
    ),
    stNadstropja: parseDbfNullableInt(
      getHeaderField(headerIndex, values, ["ST_NADSTROPJA"])
    ),
    povrsina: parseLocaleNumber(
      getHeaderField(headerIndex, values, ["POVRSINA"])
    ),
    uporPov: parseLocaleNumber(
      getHeaderField(headerIndex, values, ["UPOR_POV"])
    ),
    imaDvigalo: dvigaloRaw === null ? null : dvigaloRaw === "1",
    letoObnOken: parseDbfNullableInt(
      getHeaderField(headerIndex, values, ["LETO_OBN_OKEN"])
    ),
    letoObnInst: parseDbfNullableInt(
      getHeaderField(headerIndex, values, ["LETO_OBN_INST"])
    ),
  }
}

export function mapEv361StaParCsvRow(
  headerIndex: ReadonlyMap<string, number>,
  values: readonly string[]
): Ev361StaParRow | null {
  const eidStavba = sanitizeDbfString(
    getHeaderField(headerIndex, values, ["EID_STAVBA"])
  )
  const eidParcela = sanitizeDbfString(
    getHeaderField(headerIndex, values, ["EID_PARCELA"])
  )
  if (!eidStavba || !eidParcela) return null

  return {
    eidStavba,
    eidParcela,
    povrsinaZps: parseLocaleNumber(
      getHeaderField(headerIndex, values, ["POVRSINA_ZPS"])
    ),
  }
}

export function mapEv361DelStavbeEnotaCsvRow(
  headerIndex: ReadonlyMap<string, number>,
  values: readonly string[]
): Ev361DelStavbeEnotaRow | null {
  const eidDelStavbe = sanitizeDbfString(
    getHeaderField(headerIndex, values, ["EID_DEL_STAVBE"])
  )
  if (!eidDelStavbe) return null

  return {
    eidDelStavbe,
    idModel:
      sanitizeDbfString(
        getHeaderField(headerIndex, values, ["ID_MODEL", "MODEL"])
      ) ?? "UNKNOWN",
    raven: sanitizeDbfString(
      getHeaderField(headerIndex, values, ["RAVEN", "VREDNOSTNA_RAVEN"])
    ),
    vpliv: sanitizeDbfString(getHeaderField(headerIndex, values, ["VPLIV"])),
    posplosenaVrednost: parseLocaleNumber(
      getHeaderField(headerIndex, values, ["POSPLOSENA_VREDNOST"])
    ),
  }
}

export async function prepareEv361StagingTables(
  geoSql: SqlExecutor
): Promise<void> {
  await geoSql(
    `CREATE TABLE IF NOT EXISTS cadastre.stg_ev361_parcela (
       eid_parcela  text,
       ko_sifko     integer,
       parcela      text,
       povrsina_m2  numeric
     )`
  )
  await geoSql(
    `CREATE TABLE IF NOT EXISTS cadastre.stg_ev361_parc_enota (
       id_parc_enota        text,
       eid_parcela          text,
       id_model             text,
       delez_povrsine       numeric,
       raven                text,
       posplosena_vrednost  numeric
     )`
  )
  await geoSql(
    `CREATE TABLE IF NOT EXISTS cadastre.stg_ev361_stavba (
       eid_stavba       text,
       ko_sifko         integer,
       stev_st          integer,
       st_etaz          integer,
       leto_izg_sta     integer,
       leto_obn_strehe  integer,
       leto_obn_fasade  integer,
       st_stanovanj     integer,
       pov_stavbe       numeric,
       zps_stavba       numeric
     )`
  )
  await geoSql(
    `CREATE TABLE IF NOT EXISTS cadastre.stg_ev361_del_stavbe (
       eid_del_stavbe   text,
       eid_stavba       text,
       stev_dst         integer,
       stev_stan        integer,
       st_nadstropja    integer,
       povrsina         numeric,
       upor_pov         numeric,
       ima_dvigalo      boolean,
       leto_obn_oken    integer,
       leto_obn_inst    integer
     )`
  )
  await geoSql(
    `CREATE TABLE IF NOT EXISTS cadastre.stg_ev361_sta_par (
       eid_stavba    text,
       eid_parcela   text,
       povrsina_zps  numeric
     )`
  )
  await geoSql(
    `CREATE TABLE IF NOT EXISTS cadastre.stg_ev361_del_stavbe_enota (
       eid_del_stavbe       text,
       id_model             text,
       raven                text,
       vpliv                text,
       posplosena_vrednost  numeric
     )`
  )
  await geoSql(
    `TRUNCATE TABLE
       cadastre.stg_ev361_parcela,
       cadastre.stg_ev361_parc_enota,
       cadastre.stg_ev361_stavba,
       cadastre.stg_ev361_del_stavbe,
       cadastre.stg_ev361_sta_par,
       cadastre.stg_ev361_del_stavbe_enota`
  )
}

export async function insertEv361StavbaBatch(
  geoSql: SqlExecutor,
  batch: readonly Ev361StavbaRow[]
): Promise<void> {
  if (batch.length === 0) return
  const params: unknown[] = []
  const valuesSql = batch
    .map((r) => {
      const b = params.length
      params.push(
        r.eidStavba,
        r.koSifko,
        r.stevSt,
        r.stEtaz,
        r.letoIzgSta,
        r.letoObnStrehe,
        r.letoObnFasade,
        r.stStanovanj,
        r.povStavbe,
        r.zpsStavba
      )

      return `($${String(b + 1)}, $${String(b + 2)}::integer, $${String(b + 3)}::integer, $${String(b + 4)}::integer, $${String(b + 5)}::integer, $${String(b + 6)}::integer, $${String(b + 7)}::integer, $${String(b + 8)}::integer, $${String(b + 9)}::numeric, $${String(b + 10)}::numeric)`
    })
    .join(", ")

  await geoSql(
    `INSERT INTO cadastre.stg_ev361_stavba (
       eid_stavba, ko_sifko, stev_st, st_etaz, leto_izg_sta,
       leto_obn_strehe, leto_obn_fasade, st_stanovanj, pov_stavbe, zps_stavba
     ) VALUES ${valuesSql}`,
    params
  )
}

export async function insertEv361DelStavbeBatch(
  geoSql: SqlExecutor,
  batch: readonly Ev361DelStavbeRow[]
): Promise<void> {
  if (batch.length === 0) return
  const params: unknown[] = []
  const valuesSql = batch
    .map((r) => {
      const b = params.length
      params.push(
        r.eidDelStavbe,
        r.eidStavba,
        r.stevDst,
        r.stevStan,
        r.stNadstropja,
        r.povrsina,
        r.uporPov,
        r.imaDvigalo,
        r.letoObnOken,
        r.letoObnInst
      )

      return `($${String(b + 1)}, $${String(b + 2)}, $${String(b + 3)}::integer, $${String(b + 4)}::integer, $${String(b + 5)}::integer, $${String(b + 6)}::numeric, $${String(b + 7)}::numeric, $${String(b + 8)}::boolean, $${String(b + 9)}::integer, $${String(b + 10)}::integer)`
    })
    .join(", ")

  await geoSql(
    `INSERT INTO cadastre.stg_ev361_del_stavbe (
       eid_del_stavbe, eid_stavba, stev_dst, stev_stan, st_nadstropja,
       povrsina, upor_pov, ima_dvigalo, leto_obn_oken, leto_obn_inst
     ) VALUES ${valuesSql}`,
    params
  )
}

export async function insertEv361StaParBatch(
  geoSql: SqlExecutor,
  batch: readonly Ev361StaParRow[]
): Promise<void> {
  if (batch.length === 0) return
  const params: unknown[] = []
  const valuesSql = batch
    .map((r) => {
      const b = params.length
      params.push(r.eidStavba, r.eidParcela, r.povrsinaZps)

      return `($${String(b + 1)}, $${String(b + 2)}, $${String(b + 3)}::numeric)`
    })
    .join(", ")

  await geoSql(
    `INSERT INTO cadastre.stg_ev361_sta_par (
       eid_stavba, eid_parcela, povrsina_zps
     ) VALUES ${valuesSql}`,
    params
  )
}

export async function insertEv361DelStavbeEnotaBatch(
  geoSql: SqlExecutor,
  batch: readonly Ev361DelStavbeEnotaRow[]
): Promise<void> {
  if (batch.length === 0) return
  const params: unknown[] = []
  const valuesSql = batch
    .map((r) => {
      const b = params.length
      params.push(
        r.eidDelStavbe,
        r.idModel,
        r.raven,
        r.vpliv,
        r.posplosenaVrednost
      )

      return `($${String(b + 1)}, $${String(b + 2)}, $${String(b + 3)}, $${String(b + 4)}, $${String(b + 5)}::numeric)`
    })
    .join(", ")

  await geoSql(
    `INSERT INTO cadastre.stg_ev361_del_stavbe_enota (
       eid_del_stavbe, id_model, raven, vpliv, posplosena_vrednost
     ) VALUES ${valuesSql}`,
    params
  )
}

export async function insertEv361ParcelaBatch(
  geoSql: SqlExecutor,
  batch: readonly Ev361ParcelRow[]
): Promise<void> {
  if (batch.length === 0) return
  const params: unknown[] = []
  const valuesSql = batch
    .map((r) => {
      const base = params.length
      params.push(r.eidParcela, r.koSifko, r.parcela, r.povrsinaM2 ?? null)

      return `($${String(base + 1)}, $${String(base + 2)}::integer, $${String(base + 3)}, $${String(base + 4)}::numeric)`
    })
    .join(", ")

  await geoSql(
    `INSERT INTO cadastre.stg_ev361_parcela (
       eid_parcela, ko_sifko, parcela, povrsina_m2
     ) VALUES ${valuesSql}`,
    params
  )
}

export async function insertEv361ParcEnotaBatch(
  geoSql: SqlExecutor,
  batch: readonly Ev361ParcEnotaRow[]
): Promise<void> {
  if (batch.length === 0) return
  const params: unknown[] = []
  const valuesSql = batch
    .map((r) => {
      const base = params.length
      params.push(
        r.idParcEnota,
        r.eidParcela,
        r.idModel,
        r.delezPovrsine,
        r.raven,
        r.posplosenaVrednost
      )

      return `($${String(base + 1)}, $${String(base + 2)}, $${String(base + 3)}, $${String(base + 4)}::numeric, $${String(base + 5)}, $${String(base + 6)}::numeric)`
    })
    .join(", ")

  await geoSql(
    `INSERT INTO cadastre.stg_ev361_parc_enota (
       id_parc_enota, eid_parcela, id_model, delez_povrsine, raven, posplosena_vrednost
     ) VALUES ${valuesSql}`,
    params
  )
}

/**
 * Runs EV 361 mass-valuation ingestion via PostgreSQL staging tables and
 * in-database aggregation (`SUM`, `jsonb_agg`, join to `PARCELA` on
 * `EID_PARCELA`) inside `executeFailClosedPipelineRun()` so Node memory stays
 * flat regardless of the 16M+ input rows.
 */
export async function ingestEv361FromStaging(
  geoSql: SqlExecutor,
  opts: {
    refDate?: string
    datumStanja?: string | null
    logger?: WorkerLoggerLike
    swapOnly?: boolean
    stageData: (runId: string) => Promise<void>
  }
): Promise<PipelineRunResult> {
  const refDate = opts.refDate ?? EV_361_REF_DATE
  const datumStanja = opts.datumStanja ?? refDate

  return executeFailClosedPipelineRun(geoSql, {
    datasetKey: "EV_361_VALUATIONS",
    sourceRegister: "GURS_EV_361",
    datumStanja,
    stage: async (runId) => {
      if (!opts.swapOnly) {
        await prepareEv361StagingTables(geoSql)
        await opts.stageData(runId)
      }
      const countRows = await geoSql<{ cnt: number | string }>(
        `SELECT COUNT(DISTINCT eid_parcela)::bigint AS cnt
         FROM cadastre.stg_ev361_parc_enota
         WHERE eid_parcela IS NOT NULL AND eid_parcela <> ''`
      )
      const rowCount = Number(countRows[0]?.cnt ?? 0)

      return {
        rowCount: Number.isFinite(rowCount) ? Math.trunc(rowCount) : 0,
        datumStanja,
      }
    },
    swap: async (runId, rowCount) => {
      const swapStartMs = Date.now()
      opts.logger?.info("Starting EV 361 PostgreSQL jsonb_agg swap", {
        runId,
        rowCount,
        swapOnly: Boolean(opts.swapOnly),
      })
      await geoSql(`SET LOCAL statement_timeout = 0`)
      await geoSql(
        `CREATE INDEX IF NOT EXISTS idx_stg_ev361_parcela_eid
         ON cadastre.stg_ev361_parcela (eid_parcela)`
      )
      await geoSql(
        `CREATE INDEX IF NOT EXISTS idx_stg_ev361_parc_enota_eid
         ON cadastre.stg_ev361_parc_enota (eid_parcela)`
      )
      await geoSql(
        `ANALYZE cadastre.stg_ev361_parcela, cadastre.stg_ev361_parc_enota`
      )
      await geoSql(
        `WITH agg AS (
           SELECT
             u.eid_parcela AS eid,
             SUM(COALESCE(u.posplosena_vrednost, 0))::numeric(16, 2) AS generalized_value_eur,
             (ARRAY_AGG(u.id_model ORDER BY COALESCE(u.delez_povrsine, -1) DESC, u.id_parc_enota ASC))[1] AS model_code,
             (ARRAY_AGG(u.raven ORDER BY COALESCE(u.delez_povrsine, -1) DESC, u.id_parc_enota ASC))[1] AS value_level,
             jsonb_agg(
               jsonb_build_object(
                 'id_parc_enota', u.id_parc_enota,
                 'id_model', u.id_model,
                 'raven', u.raven,
                 'delez_povrsine', u.delez_povrsine,
                 'posplosena_vrednost', u.posplosena_vrednost
               )
               ORDER BY u.id_parc_enota
             ) AS model_breakdown
           FROM cadastre.stg_ev361_parc_enota u
           WHERE u.eid_parcela IS NOT NULL AND u.eid_parcela <> ''
           GROUP BY u.eid_parcela
         ),
         parc AS (
           SELECT DISTINCT ON (p.eid_parcela)
             p.eid_parcela,
             p.ko_sifko,
             p.parcela,
             p.povrsina_m2
           FROM cadastre.stg_ev361_parcela p
           WHERE p.eid_parcela IS NOT NULL AND p.eid_parcela <> ''
           ORDER BY p.eid_parcela
         )
         INSERT INTO cadastre.parcel_valuation_ren (
           eid, ko_id, parcel_no, model_code, value_level,
           generalized_value_eur, value_eur_m2, ref_date, datum_stanja,
           pipeline_run_id, subject_type, match_method, model_breakdown,
           source_attribution, updated_at
         )
         SELECT
           a.eid,
           p.ko_sifko,
           p.parcela,
           a.model_code,
           a.value_level,
           a.generalized_value_eur,
           CASE
             WHEN p.povrsina_m2 IS NOT NULL AND p.povrsina_m2 > 0
               THEN ROUND((a.generalized_value_eur / p.povrsina_m2)::numeric, 2)
             ELSE NULL
           END AS value_eur_m2,
           $1::date,
           $2::date,
           $3::uuid,
           'parcel',
           'eid',
           a.model_breakdown,
           'GURS EV 361 (ZMVN-1)',
           now()
         FROM agg a
         LEFT JOIN parc p ON p.eid_parcela = a.eid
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
        [refDate, datumStanja, runId]
      )
      await geoSql(
        `CREATE INDEX IF NOT EXISTS idx_stg_ev361_stavba_eid
         ON cadastre.stg_ev361_stavba (eid_stavba)`
      )
      await geoSql(
        `CREATE INDEX IF NOT EXISTS idx_stg_ev361_del_stavbe_eid
         ON cadastre.stg_ev361_del_stavbe (eid_del_stavbe)`
      )
      await geoSql(
        `CREATE INDEX IF NOT EXISTS idx_stg_ev361_del_stavbe_stavba
         ON cadastre.stg_ev361_del_stavbe (eid_stavba)`
      )
      await geoSql(
        `CREATE INDEX IF NOT EXISTS idx_stg_ev361_sta_par_stavba
         ON cadastre.stg_ev361_sta_par (eid_stavba)`
      )
      await geoSql(
        `CREATE INDEX IF NOT EXISTS idx_stg_ev361_dse_eid
         ON cadastre.stg_ev361_del_stavbe_enota (eid_del_stavbe)`
      )
      await geoSql(
        `ANALYZE
           cadastre.stg_ev361_stavba,
           cadastre.stg_ev361_del_stavbe,
           cadastre.stg_ev361_sta_par,
           cadastre.stg_ev361_del_stavbe_enota`
      )
      // Unit-level EV 361 valuations (strictly separate from parcel/land EV 361)
      await geoSql(
        `WITH unit_agg AS (
           SELECT
             e.eid_del_stavbe,
             SUM(COALESCE(e.posplosena_vrednost, 0))::numeric(16, 2) AS generalized_value_eur,
             (ARRAY_AGG(e.id_model ORDER BY COALESCE(e.posplosena_vrednost, -1) DESC, e.id_model ASC))[1] AS model_code,
             (ARRAY_AGG(e.raven ORDER BY COALESCE(e.posplosena_vrednost, -1) DESC, e.id_model ASC))[1] AS value_level,
             jsonb_agg(
               jsonb_build_object(
                 'id_model', e.id_model,
                 'raven', e.raven,
                 'vpliv', e.vpliv,
                 'posplosena_vrednost', e.posplosena_vrednost
               )
               ORDER BY e.id_model
             ) AS model_breakdown
           FROM cadastre.stg_ev361_del_stavbe_enota e
           WHERE e.eid_del_stavbe IS NOT NULL AND e.eid_del_stavbe <> ''
           GROUP BY e.eid_del_stavbe
         ),
         ds AS (
           SELECT DISTINCT ON (d.eid_del_stavbe)
             d.*
           FROM cadastre.stg_ev361_del_stavbe d
           WHERE d.eid_del_stavbe IS NOT NULL AND d.eid_del_stavbe <> ''
           ORDER BY d.eid_del_stavbe
         ),
         st AS (
           SELECT DISTINCT ON (s.eid_stavba)
             s.eid_stavba, s.ko_sifko, s.stev_st
           FROM cadastre.stg_ev361_stavba s
           WHERE s.eid_stavba IS NOT NULL AND s.eid_stavba <> ''
           ORDER BY s.eid_stavba
         )
         INSERT INTO cadastre.ev361_unit_valuation (
           del_stavbe_eid, stavba_eid, ko_id, building_number, part_number,
           apartment_number, floor_no, area_m2, usable_area_m2, has_elevator,
           windows_renovation_year, installations_renovation_year,
           model_code, value_level, generalized_value_eur, model_breakdown,
           ref_date, datum_stanja, pipeline_run_id, source_attribution, updated_at
         )
         SELECT
           ua.eid_del_stavbe,
           ds.eid_stavba,
           st.ko_sifko,
           st.stev_st,
           ds.stev_dst,
           ds.stev_stan,
           ds.st_nadstropja,
           ds.povrsina,
           ds.upor_pov,
           ds.ima_dvigalo,
           ds.leto_obn_oken,
           ds.leto_obn_inst,
           ua.model_code,
           ua.value_level,
           ua.generalized_value_eur,
           ua.model_breakdown,
           $1::date,
           $2::date,
           $3::uuid,
           'GURS EV 361 (ZMVN-1)',
           now()
         FROM unit_agg ua
         JOIN ds ON ds.eid_del_stavbe = ua.eid_del_stavbe
         LEFT JOIN st ON st.eid_stavba = ds.eid_stavba
         ON CONFLICT (del_stavbe_eid) DO UPDATE SET
           stavba_eid = EXCLUDED.stavba_eid,
           ko_id = EXCLUDED.ko_id,
           building_number = EXCLUDED.building_number,
           part_number = EXCLUDED.part_number,
           apartment_number = EXCLUDED.apartment_number,
           floor_no = EXCLUDED.floor_no,
           area_m2 = EXCLUDED.area_m2,
           usable_area_m2 = EXCLUDED.usable_area_m2,
           has_elevator = EXCLUDED.has_elevator,
           windows_renovation_year = EXCLUDED.windows_renovation_year,
           installations_renovation_year = EXCLUDED.installations_renovation_year,
           model_code = EXCLUDED.model_code,
           value_level = EXCLUDED.value_level,
           generalized_value_eur = EXCLUDED.generalized_value_eur,
           model_breakdown = EXCLUDED.model_breakdown,
           ref_date = EXCLUDED.ref_date,
           datum_stanja = EXCLUDED.datum_stanja,
           pipeline_run_id = EXCLUDED.pipeline_run_id,
           source_attribution = EXCLUDED.source_attribution,
           updated_at = now()`,
        [refDate, datumStanja, runId]
      )
      // Building-level EV 361 valuations rolled up from DEL_STAVBE_ENOTA only
      await geoSql(
        `WITH bldg_parc AS (
           SELECT
             sp.eid_stavba,
             ARRAY_AGG(DISTINCT sp.eid_parcela ORDER BY sp.eid_parcela) AS parcel_eids
           FROM cadastre.stg_ev361_sta_par sp
           WHERE sp.eid_stavba IS NOT NULL AND sp.eid_parcela IS NOT NULL
           GROUP BY sp.eid_stavba
         ),
         bldg_val AS (
           SELECT
             u.stavba_eid AS eid_stavba,
             COUNT(*)::integer AS units_count,
             SUM(COALESCE(u.generalized_value_eur, 0))::numeric(16, 2) AS generalized_value_eur,
             jsonb_agg(
               jsonb_build_object(
                 'del_stavbe_eid', u.del_stavbe_eid,
                 'part_number', u.part_number,
                 'model_code', u.model_code,
                 'value_level', u.value_level,
                 'generalized_value_eur', u.generalized_value_eur
               )
               ORDER BY COALESCE(u.part_number, 0), u.del_stavbe_eid
             ) AS model_breakdown
           FROM cadastre.ev361_unit_valuation u
           WHERE u.pipeline_run_id = $3::uuid
           GROUP BY u.stavba_eid
         ),
         st AS (
           SELECT DISTINCT ON (s.eid_stavba)
             s.*
           FROM cadastre.stg_ev361_stavba s
           WHERE s.eid_stavba IS NOT NULL AND s.eid_stavba <> ''
           ORDER BY s.eid_stavba
         )
         INSERT INTO cadastre.ev361_building_valuation (
           stavba_eid, ko_id, building_number, year_built,
           roof_renovation_year, facade_renovation_year, floors,
           apartments_count, area_m2, footprint_area_m2, parcel_eids,
           units_count, generalized_value_eur, model_breakdown,
           ref_date, datum_stanja, pipeline_run_id, source_attribution, updated_at
         )
         SELECT
           st.eid_stavba,
           st.ko_sifko,
           st.stev_st,
           st.leto_izg_sta,
           st.leto_obn_strehe,
           st.leto_obn_fasade,
           st.st_etaz,
           st.st_stanovanj,
           st.pov_stavbe,
           st.zps_stavba,
           COALESCE(bp.parcel_eids, '{}'::text[]),
           COALESCE(bv.units_count, 0),
           bv.generalized_value_eur,
           COALESCE(bv.model_breakdown, '[]'::jsonb),
           $1::date,
           $2::date,
           $3::uuid,
           'GURS EV 361 (ZMVN-1)',
           now()
         FROM st
         LEFT JOIN bldg_parc bp ON bp.eid_stavba = st.eid_stavba
         LEFT JOIN bldg_val bv ON bv.eid_stavba = st.eid_stavba
         WHERE bv.units_count IS NOT NULL AND bv.units_count > 0
         ON CONFLICT (stavba_eid) DO UPDATE SET
           ko_id = EXCLUDED.ko_id,
           building_number = EXCLUDED.building_number,
           year_built = EXCLUDED.year_built,
           roof_renovation_year = EXCLUDED.roof_renovation_year,
           facade_renovation_year = EXCLUDED.facade_renovation_year,
           floors = EXCLUDED.floors,
           apartments_count = EXCLUDED.apartments_count,
           area_m2 = EXCLUDED.area_m2,
           footprint_area_m2 = EXCLUDED.footprint_area_m2,
           parcel_eids = EXCLUDED.parcel_eids,
           units_count = EXCLUDED.units_count,
           generalized_value_eur = EXCLUDED.generalized_value_eur,
           model_breakdown = EXCLUDED.model_breakdown,
           ref_date = EXCLUDED.ref_date,
           datum_stanja = EXCLUDED.datum_stanja,
           pipeline_run_id = EXCLUDED.pipeline_run_id,
           source_attribution = EXCLUDED.source_attribution,
           updated_at = now()`,
        [refDate, datumStanja, runId]
      )
      await geoSql(
        `TRUNCATE TABLE
           cadastre.stg_ev361_parcela,
           cadastre.stg_ev361_parc_enota,
           cadastre.stg_ev361_stavba,
           cadastre.stg_ev361_del_stavbe,
           cadastre.stg_ev361_sta_par,
           cadastre.stg_ev361_del_stavbe_enota`
      )
      opts.logger?.info("Swapped EV 361 valuations from staging", {
        runId,
        count: rowCount,
        durationMs: Date.now() - swapStartMs,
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
    batchSize?: number
  }
): Promise<PipelineRunResult> {
  const batchSize = opts.batchSize ?? UPSERT_BATCH_SIZE

  return executeFailClosedPipelineRun(geoSql, {
    datasetKey: "EV_361_VALUATIONS",
    sourceRegister: "GURS_EV_361",
    datumStanja: opts.datumStanja ?? EV_361_REF_DATE,
    stage: async () => ({
      rowCount: opts.rows.length,
      datumStanja: opts.datumStanja ?? EV_361_REF_DATE,
    }),
    swap: async (runId) => {
      await runBatchedUpsert(opts.rows, batchSize, async (batch) => {
        const params: unknown[] = []
        const valuesSql = batch
          .map((r) => {
            const base = params.length
            params.push(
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
              JSON.stringify(r.modelBreakdown)
            )

            return `($${String(base + 1)}, $${String(base + 2)}, $${String(base + 3)}, $${String(base + 4)}, $${String(base + 5)}, $${String(base + 6)}, $${String(base + 7)}, $${String(base + 8)}::date, $${String(base + 9)}::date, $${String(base + 10)}::uuid, $${String(base + 11)}, $${String(base + 12)}, $${String(base + 13)}::jsonb, 'GURS EV 361 (ZMVN-1)', now())`
          })
          .join(", ")

        await geoSql(
          `INSERT INTO cadastre.parcel_valuation_ren (
             eid, ko_id, parcel_no, model_code, value_level,
             generalized_value_eur, value_eur_m2, ref_date, datum_stanja,
             pipeline_run_id, subject_type, match_method, model_breakdown,
             source_attribution, updated_at
           ) VALUES ${valuesSql}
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
          params
        )
      })
      opts.logger?.info("Swapped EV 361 valuations", {
        runId,
        count: opts.rows.length,
      })
    },
  })
}
