/**
 * Idempotent GURS Register naslovov (KN_SLO_NASLOVI_HS / RN) ingestion into `cadastre.address_search`.
 *
 * Modes:
 *   1. Bulk mode (default, or --bulk): fetches the official GURS JGP archive
 *      (Group 121 / Product 141: KN_SLO_NASLOVI_HS) using a standard User-Agent,
 *      bulk-upserts all ~580k Slovenian house-number addresses, and links each
 *      address to its primary parcel via `cadastre.building_parcels`.
 *   2. Incremental WFS mode (--ko=<ko_id> or --bbox=<minX,minY,maxX,maxY>):
 *      fetches a single KO or bbox from GURS WFS `SI.GURS.KN:NASLOVI_HS`.
 *
 * Usage:
 *   node --experimental-strip-types scripts/geo/ingest-gurs-rn.ts --bulk
 *   node --experimental-strip-types scripts/geo/ingest-gurs-rn.ts --bulk --cache-dir=/tmp/gurs-bulk
 *   node --experimental-strip-types scripts/geo/ingest-gurs-rn.ts --ko=1727
 */
import { execFileSync, spawn } from "node:child_process"
import fs from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import readline from "node:readline"

import type { Pool as PgPool } from "pg"

const GURS_WFS_URL = "https://ipi.eprostor.gov.si/wfs-si-gurs-kn/wfs"
const JGP_API_BASE = "https://ipi.eprostor.gov.si/jgp-service-api"
const BROWSER_UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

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

function parseCsvLine(line: string): string[] {
  const out: string[] = []
  let cur = ""
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"'
        i += 1
      } else {
        inQuotes = !inQuotes
      }
    } else if (ch === "," && !inQuotes) {
      out.push(cur)
      cur = ""
    } else {
      cur += ch
    }
  }
  out.push(cur)

  return out
}

function buildSearchText(
  street: string | null,
  houseNumber: string,
  postalCode: string | null,
  settlement: string,
  municipality: string
): string {
  return [
    street ? `${street} ${houseNumber}` : `${settlement} ${houseNumber}`,
    postalCode,
    settlement || municipality,
  ]
    .filter(Boolean)
    .join(", ")
}

async function ensureJgpArchive(
  groupId: number,
  displayCompositeProductId: number,
  outPath: string,
  refresh: boolean
): Promise<void> {
  if (!refresh && fs.existsSync(outPath) && fs.statSync(outPath).size > 1024) {
    console.warn(`Using cached archive: ${outPath}`)

    return
  }

  const metaUrl = `${JGP_API_BASE}/display-views/groups/${String(groupId)}/composite-products/${String(displayCompositeProductId)}/file?filterParam=DRZAVA&filterValue=1`
  const metaRes = await fetch(metaUrl, {
    headers: { "User-Agent": BROWSER_UA },
    signal: AbortSignal.timeout(30_000),
  })
  if (!metaRes.ok) {
    throw new Error(
      `JGP metadata request failed (${String(metaRes.status)}) for ${metaUrl}`
    )
  }
  const { url } = (await metaRes.json()) as { url?: string }
  if (!url) {
    throw new Error(`Missing download url in JGP response for ${metaUrl}`)
  }

  console.warn(`Downloading ${outPath} ...`)
  fs.mkdirSync(path.dirname(outPath), { recursive: true })
  execFileSync("/usr/bin/curl", ["-fL", "-A", BROWSER_UA, "-o", outPath, url], {
    stdio: "inherit",
  })
}

async function ingestBulkFromZip(
  pool: PgPool,
  cacheDir: string,
  refresh: boolean
): Promise<void> {
  const zipPath = path.join(cacheDir, "KN_SLO_NASLOVI_HS.zip")
  await ensureJgpArchive(121, 141, zipPath, refresh)

  const child = spawn("/usr/bin/unzip", ["-p", zipPath], {
    stdio: ["ignore", "pipe", "inherit"],
  })
  const rl = readline.createInterface({
    input: child.stdout,
    crlfDelay: Infinity,
  })

  let headerIdx: Record<string, number> | null = null
  const BATCH_SIZE = 5000

  let bHsEid: string[] = []
  let bKoId: (number | null)[] = []
  let bMunicipality: string[] = []
  let bSettlement: string[] = []
  let bStreet: (string | null)[] = []
  let bHouseNumber: string[] = []
  let bPostalCode: (string | null)[] = []
  let bSearchText: string[] = []
  let bStavbaEid: (string | null)[] = []
  let bStStavbe: (string | null)[] = []
  let bE: number[] = []
  let bN: number[] = []

  let processed = 0
  let skipped = 0

  const flush = async () => {
    if (bHsEid.length === 0) return
    await pool.query(
      `INSERT INTO cadastre.address_search (
         hs_eid, ko_id, municipality, settlement, street, house_number,
         postal_code, search_text, stavba_eid, st_stavbe, centroid
       )
       SELECT
         t.hs_eid, t.ko_id, t.municipality, t.settlement, t.street, t.house_number,
         t.postal_code, t.search_text, t.stavba_eid, t.st_stavbe,
         ST_SetSRID(ST_Point(t.e, t.n), 3794)
       FROM unnest(
         $1::text[], $2::int[], $3::text[], $4::text[], $5::text[], $6::text[],
         $7::text[], $8::text[], $9::text[], $10::text[], $11::double precision[], $12::double precision[]
       ) AS t(
         hs_eid, ko_id, municipality, settlement, street, house_number,
         postal_code, search_text, stavba_eid, st_stavbe, e, n
       )
       ON CONFLICT (hs_eid) DO UPDATE SET
         ko_id = COALESCE(cadastre.address_search.ko_id, EXCLUDED.ko_id),
         municipality = EXCLUDED.municipality,
         settlement = EXCLUDED.settlement,
         street = EXCLUDED.street,
         house_number = EXCLUDED.house_number,
         postal_code = EXCLUDED.postal_code,
         search_text = EXCLUDED.search_text,
         stavba_eid = EXCLUDED.stavba_eid,
         st_stavbe = EXCLUDED.st_stavbe,
         centroid = EXCLUDED.centroid`,
      [
        bHsEid,
        bKoId,
        bMunicipality,
        bSettlement,
        bStreet,
        bHouseNumber,
        bPostalCode,
        bSearchText,
        bStavbaEid,
        bStStavbe,
        bE,
        bN,
      ]
    )
    processed += bHsEid.length
    if (processed % 100_000 === 0) {
      console.warn(`Upserted ${String(processed)} address_search rows...`)
    }
    bHsEid = []
    bKoId = []
    bMunicipality = []
    bSettlement = []
    bStreet = []
    bHouseNumber = []
    bPostalCode = []
    bSearchText = []
    bStavbaEid = []
    bStStavbe = []
    bE = []
    bN = []
  }

  for await (const line of rl) {
    if (!line) continue
    if (!headerIdx) {
      const cols = parseCsvLine(line)
      headerIdx = {}
      for (const [i, col] of cols.entries()) {
        headerIdx[col!.trim()] = i
      }
      continue
    }

    const row = parseCsvLine(line)
    const get = (col: string) => (row[headerIdx[col] ?? -1] ?? "").trim()

    const e = Number(get("E"))
    const n = Number(get("N"))
    const hsNum = get("HS_STEVILKA")
    if (!Number.isFinite(e) || !Number.isFinite(n) || !hsNum) {
      skipped += 1
      continue
    }

    const hsAdd = get("HS_DODATEK")
    const houseNumber = `${hsNum}${hsAdd}`
    const hsEid = get("EID_HISNA_STEVILKA")
    if (!hsEid) {
      skipped += 1
      continue
    }

    const street = get("ULICA_NAZIV") || null
    const settlement = get("NASELJE_NAZIV") || get("POSTNI_OKOLIS_NAZIV") || ""
    const municipality = get("OBCINA_NAZIV") || settlement
    const postalCode = get("POSTNI_OKOLIS_SIFRA") || null
    const koRaw = Number(get("KO_ID"))
    const koId = Number.isSafeInteger(koRaw) && koRaw > 0 ? koRaw : null
    const stavbaEid = get("EID_STAVBA") || null
    const stStavbe = get("ST_STAVBE") || null

    const searchText = buildSearchText(
      street,
      houseNumber,
      postalCode,
      settlement,
      municipality
    )

    bHsEid.push(hsEid)
    bKoId.push(koId)
    bMunicipality.push(municipality)
    bSettlement.push(settlement)
    bStreet.push(street)
    bHouseNumber.push(houseNumber)
    bPostalCode.push(postalCode)
    bSearchText.push(searchText)
    bStavbaEid.push(stavbaEid)
    bStStavbe.push(stStavbe)
    bE.push(e)
    bN.push(n)

    if (bHsEid.length >= BATCH_SIZE) {
      await flush()
    }
  }
  await flush()

  console.warn("Linking address_search rows to primary building_parcels...")
  const linkRes = await pool.query(
    `UPDATE cadastre.address_search a
     SET
       parcel_eid = bp.parcel_eid,
       ko_id = bp.ko_id,
       parcel_number = bp.parcel_number
     FROM cadastre.building_parcels bp
     WHERE a.stavba_eid = bp.stavba_eid
       AND bp.is_primary = true
       AND (
         a.parcel_eid IS DISTINCT FROM bp.parcel_eid
         OR a.ko_id IS DISTINCT FROM bp.ko_id
         OR a.parcel_number IS DISTINCT FROM bp.parcel_number
       )`
  )

  console.warn(
    `GURS RN bulk ingestion complete: upserted=${String(processed)}, skipped=${String(skipped)}, linkedParcels=${String(linkRes.rowCount ?? 0)}`
  )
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
    headers: { "user-agent": BROWSER_UA },
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) return []
  const payload = (await res.json()) as { features?: NaslovHsFeature[] }

  return Array.isArray(payload.features) ? payload.features : []
}

async function upsertWfsFeature(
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
  const stavbaEid = p.EID_STAVBA ? String(p.EID_STAVBA).trim() : null
  const stStavbe =
    p.ST_STAVBE !== null && p.ST_STAVBE !== undefined
      ? String(p.ST_STAVBE).trim()
      : null

  let parcelHit: null | {
    parcel_eid: string | null
    ko_id: number
    parcel_number: string
  } = null

  if (stavbaEid) {
    const bpRes = await pool.query<{
      parcel_eid: string | null
      ko_id: number
      parcel_number: string
    }>(
      `SELECT parcel_eid, ko_id, parcel_number
       FROM cadastre.building_parcels
       WHERE stavba_eid = $1
       ORDER BY is_primary DESC, overlap_m2 DESC NULLS LAST
       LIMIT 1`,
      [stavbaEid]
    )
    parcelHit = bpRes.rows[0] ?? null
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

  const searchText = buildSearchText(
    street,
    houseNumber,
    postalCode,
    settlement,
    municipality
  )

  await pool.query(
    `INSERT INTO cadastre.address_search (
       hs_eid, parcel_eid, ko_id, parcel_number, municipality,
       settlement, street, house_number, postal_code,
       search_text, stavba_eid, st_stavbe, centroid
     ) VALUES (
       $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12,
       ST_SetSRID(ST_Point($13, $14), 3794)
     )
     ON CONFLICT (hs_eid) DO UPDATE SET
       parcel_eid = COALESCE(EXCLUDED.parcel_eid, cadastre.address_search.parcel_eid),
       ko_id = COALESCE(EXCLUDED.ko_id, cadastre.address_search.ko_id),
       parcel_number = COALESCE(EXCLUDED.parcel_number, cadastre.address_search.parcel_number),
       municipality = EXCLUDED.municipality,
       settlement = EXCLUDED.settlement,
       street = EXCLUDED.street,
       house_number = EXCLUDED.house_number,
       postal_code = EXCLUDED.postal_code,
       search_text = EXCLUDED.search_text,
       stavba_eid = EXCLUDED.stavba_eid,
       st_stavbe = EXCLUDED.st_stavbe,
       centroid = EXCLUDED.centroid`,
    [
      hsEid,
      parcelHit?.parcel_eid ?? null,
      parcelHit?.ko_id ?? (typeof p.KO_ID === "number" ? p.KO_ID : null),
      parcelHit?.parcel_number ?? null,
      municipality,
      settlement,
      street,
      houseNumber,
      postalCode,
      searchText,
      stavbaEid,
      stStavbe,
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

const dbUrlArg = process.argv.find((a) => a.startsWith("--db-url="))?.slice(9)
const geoUrl = (dbUrlArg ?? process.env.DATABASE_URL_GEO ?? "").trim()
if (!geoUrl) {
  throw new Error("DATABASE_URL_GEO (or --db-url=...) is required.")
}

const koArg = process.argv.find((a) => a.startsWith("--ko="))?.slice(5)
const bboxArg = process.argv.find((a) => a.startsWith("--bbox="))?.slice(7)
const cacheDir =
  process.argv.find((a) => a.startsWith("--cache-dir="))?.slice(12) ??
  path.join(process.cwd(), ".cache", "gurs-bulk")
const refresh = process.argv.includes("--refresh")

const require = createRequire(import.meta.url)
const pgPath = require.resolve("pg", {
  paths: [".", "packages/db", "apps/ui"],
})
const { Pool } = require(pgPath) as { Pool: typeof PgPool }
const pool = new Pool({ connectionString: geoUrl })

try {
  if (!koArg && !bboxArg) {
    await ingestBulkFromZip(pool, cacheDir, refresh)
  } else {
    const filterParam = koArg
      ? `CQL_FILTER=${encodeURIComponent(`KO_ID=${String(Number(koArg))}`)}`
      : `bbox=${encodeURIComponent(`${bboxArg!},EPSG:3794`)}`

    let startIndex = 0
    const pageSize = 500
    let upserted = 0
    let skipped = 0

    while (true) {
      const features = await fetchNasloviPage(filterParam, startIndex, pageSize)
      if (features.length === 0) break

      for (const feat of features) {
        if (await upsertWfsFeature(pool, feat)) {
          upserted += 1
        } else {
          skipped += 1
        }
      }

      if (features.length < pageSize) break
      startIndex += pageSize
    }

    console.warn(
      `GURS RN WFS ingestion complete: upserted=${String(upserted)}, skipped=${String(skipped)}`
    )
  }
} finally {
  await pool.end()
}
