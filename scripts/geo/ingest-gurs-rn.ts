/**
 * Idempotent GURS Register naslovov (RN / NASLOVI_HS) ingestion into cadastre.address_search.
 * Resolves each house number deterministically via EID_STAVBA -> cadastre.buildings -> cadastre.parcels
 * or exact EPSG:3794 building-centroid ST_Covers against cadastre.parcels.
 *
 * Usage:
 *   node --experimental-strip-types scripts/geo/ingest-gurs-rn.ts --ko=1727
 *   node --experimental-strip-types scripts/geo/ingest-gurs-rn.ts --bbox=460000,99000,464000,103000
 */
import { createRequire } from "node:module"

import type { Pool as PgPool } from "pg"

const GURS_WFS_URL = "https://ipi.eprostor.gov.si/wfs-si-gurs-kn/wfs"

type StrNum = string | number

interface NaslovHsFeature {
  properties?: {
    EID?: StrNum
    HS_MID?: StrNum
    ULICA_NAZIV?: string | null
    NASELJE_NAZIV?: string | null
    OBCINA_NAZIV?: string | null
    POSTNI_OKOLIS_SIFRA?: StrNum | null
    POSTNI_OKOLIS_NAZIV?: string | null
    HS_STEVILKA?: StrNum | null
    HS_DODATEK?: string | null
    E?: number | null
    N?: number | null
    KO_ID?: number | null
    ST_STAVBE?: StrNum | null
    EID_STAVBA?: string | null
  }
}

function normalizeSearchText(input: string): string {
  return input
    .normalize("NFD")
    .replaceAll(/[\u{0300}-\u{036F}]/gu, "")
    .replaceAll("đ", "d")
    .replaceAll("Đ", "D")
    .toLowerCase()
    .replaceAll(/\s+/g, " ")
    .trim()
}

async function fetchNasloviPage(
  cqlOrBbox: string,
  startIndex: number,
  count: number
): Promise<NaslovHsFeature[]> {
  const url =
    `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
    `&typeNames=SI.GURS.KN:NASLOVI_HS&${cqlOrBbox}` +
    `&srsName=EPSG:3794&startIndex=${String(startIndex)}&count=${String(count)}&outputFormat=application/json`

  const res = await fetch(url, {
    headers: { "user-agent": "geopodatki.si/1.0 (+https://geopodatki.si)" },
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) return []
  const payload = (await res.json()) as { features?: NaslovHsFeature[] }

  return Array.isArray(payload.features) ? payload.features : []
}

async function upsertFeature(
  pool: PgPool,
  feat: NaslovHsFeature
): Promise<boolean> {
  const p = feat.properties
  if (!p || typeof p.E !== "number" || typeof p.N !== "number") {
    return false
  }
  const hsNum =
    p.HS_STEVILKA !== null && p.HS_STEVILKA !== undefined
      ? String(p.HS_STEVILKA).trim()
      : ""
  const hsAdd = p.HS_DODATEK?.trim() ?? ""
  const houseNumber = `${hsNum}${hsAdd}`
  if (!houseNumber) {
    return false
  }

  const hsEid = String(
    p.EID ?? p.HS_MID ?? `${String(p.KO_ID ?? 0)}-${p.E}-${p.N}-${houseNumber}`
  )
  const street = p.ULICA_NAZIV?.trim() ?? null
  const settlement =
    p.NASELJE_NAZIV?.trim() || p.POSTNI_OKOLIS_NAZIV?.trim() || ""
  const municipality = p.OBCINA_NAZIV?.trim() || settlement
  const postalCode =
    p.POSTNI_OKOLIS_SIFRA !== null && p.POSTNI_OKOLIS_SIFRA !== undefined
      ? String(p.POSTNI_OKOLIS_SIFRA).trim()
      : null

  let parcelHit: null | {
    parcel_eid: string
    ko_id: number
    parcel_number: string
  } = null

  if (p.EID_STAVBA) {
    const bRes = await pool.query<{
      parcel_eid: string
      ko_id: number
      parcel_number: string
    }>(
      `SELECT p.eid AS parcel_eid, p.ko_id, p.parcel_number
       FROM cadastre.buildings b
       JOIN cadastre.parcels p ON p.eid = b.parcel_eid
       WHERE b.stavba_eid = $1
       LIMIT 1`,
      [String(p.EID_STAVBA)]
    )
    parcelHit = bRes.rows[0] ?? null
  }

  if (!parcelHit) {
    const pRes = await pool.query<{
      parcel_eid: string
      ko_id: number
      parcel_number: string
    }>(
      `SELECT p.eid AS parcel_eid, p.ko_id, p.parcel_number
       FROM cadastre.parcels p
       WHERE p.geom IS NOT NULL
         AND ST_Covers(p.geom, ST_SetSRID(ST_Point($1, $2), 3794))
       LIMIT 1`,
      [p.E, p.N]
    )
    parcelHit = pRes.rows[0] ?? null
  }

  if (!parcelHit) {
    return false
  }

  const searchText = [
    street ? `${street} ${houseNumber}` : `${settlement} ${houseNumber}`,
    postalCode,
    settlement || municipality,
  ]
    .filter(Boolean)
    .join(", ")

  await pool.query(
    `INSERT INTO cadastre.address_search (
       hs_eid, parcel_eid, ko_id, parcel_number, municipality,
       settlement, street, house_number, postal_code,
       search_text, search_normalized, centroid
     ) VALUES (
       $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11,
       ST_SetSRID(ST_Point($12, $13), 3794)
     )
     ON CONFLICT (hs_eid) DO UPDATE SET
       parcel_eid = EXCLUDED.parcel_eid,
       ko_id = EXCLUDED.ko_id,
       parcel_number = EXCLUDED.parcel_number,
       municipality = EXCLUDED.municipality,
       settlement = EXCLUDED.settlement,
       street = EXCLUDED.street,
       house_number = EXCLUDED.house_number,
       postal_code = EXCLUDED.postal_code,
       search_text = EXCLUDED.search_text,
       search_normalized = EXCLUDED.search_normalized,
       centroid = EXCLUDED.centroid`,
    [
      hsEid,
      parcelHit.parcel_eid,
      parcelHit.ko_id,
      parcelHit.parcel_number,
      municipality,
      settlement,
      street,
      houseNumber,
      postalCode,
      searchText,
      normalizeSearchText(searchText),
      p.E,
      p.N,
    ]
  )

  return true
}

for (const envPath of ["apps/ui/.env.local", "apps/ui/.env", ".env"]) {
  try {
    process.loadEnvFile(envPath)
    break
  } catch {
    // Optional env file
  }
}

const geoUrl = process.env.DATABASE_URL_GEO?.trim()
if (!geoUrl) {
  throw new Error("DATABASE_URL_GEO is required.")
}

const koArg = process.argv.find((a) => a.startsWith("--ko="))?.slice(5)
const bboxArg = process.argv.find((a) => a.startsWith("--bbox="))?.slice(7)
if (!koArg && !bboxArg) {
  throw new Error("Provide --ko=<ko_id> or --bbox=<minX,minY,maxX,maxY>")
}

const filterParam = koArg
  ? `CQL_FILTER=${encodeURIComponent(`KO_ID=${String(Number(koArg))}`)}`
  : `bbox=${encodeURIComponent(`${bboxArg!},EPSG:3794`)}`

const require = createRequire(import.meta.url)
const pgPath = require.resolve("pg", {
  paths: [".", "packages/db", "apps/ui"],
})
const { Pool } = require(pgPath) as { Pool: typeof PgPool }
const pool = new Pool({ connectionString: geoUrl })

let startIndex = 0
const pageSize = 500
let upserted = 0
let skipped = 0

try {
  while (true) {
    const features = await fetchNasloviPage(filterParam, startIndex, pageSize)
    if (features.length === 0) break

    for (const feat of features) {
      if (await upsertFeature(pool, feat)) {
        upserted += 1
      } else {
        skipped += 1
      }
    }

    if (features.length < pageSize) break
    startIndex += pageSize
  }

  console.warn(
    `GURS RN ingestion complete: upserted=${String(upserted)}, skipped=${String(skipped)}`
  )
} finally {
  await pool.end()
}
