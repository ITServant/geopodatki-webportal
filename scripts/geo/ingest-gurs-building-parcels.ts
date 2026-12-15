/**
 * Idempotent bulk ingestion of official GURS KN building-to-parcel links (STAVBE_PARCELE)
 * into `cadastre.building_parcels` in `geopodatki_geo`.
 *
 * Fetches official GURS JGP archives (or reuses cached zips in --cache-dir):
 *   - Group 121 / Product 14: KN_SLO_STAVBE_SLO (STAVBE_PARCELE + STAVBE)
 *   - Group 122 / Product 25: KN_SLO_PARCELE_SLO (PARCELE attributes for KO_ID + ST_PARCELE)
 *
 * Usage:
 *   NODE_OPTIONS="--max-old-space-size=4096" node --experimental-strip-types scripts/geo/ingest-gurs-building-parcels.ts
 *   node --experimental-strip-types scripts/geo/ingest-gurs-building-parcels.ts --cache-dir=/tmp/gurs-bulk
 */
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"

import type { Pool as PgPool } from "pg"

const JGP_API_BASE = "https://ipi.eprostor.gov.si/jgp-service-api"
const BROWSER_UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

interface DbfField {
  name: string
  type: string
  len: number
}

function parseDbfHeader(fd: number): {
  numRecords: number
  headerLen: number
  recLen: number
  fields: DbfField[]
} {
  const hdr = Buffer.alloc(32)
  fs.readSync(fd, hdr, 0, 32, 0)
  const numRecords = hdr.readUInt32LE(4)
  const headerLen = hdr.readUInt16LE(8)
  const recLen = hdr.readUInt16LE(10)

  const fieldsBuf = Buffer.alloc(headerLen - 32)
  fs.readSync(fd, fieldsBuf, 0, fieldsBuf.length, 32)
  const fields: DbfField[] = []
  for (let off = 0; off + 32 <= fieldsBuf.length; off += 32) {
    if (fieldsBuf[off] === 0x0d) break
    const name = fieldsBuf
      .subarray(off, off + 11)
      .toString("ascii")
      .replaceAll(/\0.*$/g, "")
    const type = String.fromCodePoint(fieldsBuf[off + 11]!)
    const len = fieldsBuf[off + 16]!
    fields.push({ name, type, len })
  }

  return { numRecords, headerLen, recLen, fields }
}

function decodeDbfRow(
  buf: Buffer,
  base: number,
  offsets: (null | { start: number; len: number })[]
): string[] {
  const vals: string[] = Array.from({ length: offsets.length })
  for (const [k, spec] of offsets.entries()) {
    vals[k] = spec
      ? buf
          .subarray(base + spec.start, base + spec.start + spec.len)
          .toString("utf8")
          .trim()
      : ""
  }

  return vals
}

function streamDbfRecords(
  filePath: string,
  wantedFields: string[],
  onRow: (values: string[]) => void
): number {
  const fd = fs.openSync(filePath, "r")
  try {
    const { numRecords, headerLen, recLen, fields } = parseDbfHeader(fd)
    const offsets: (null | { start: number; len: number })[] = []
    let pos = 1
    const fieldMap = new Map<string, { start: number; len: number }>()
    for (const f of fields) {
      fieldMap.set(f.name, { start: pos, len: f.len })
      pos += f.len
    }
    for (const name of wantedFields) {
      offsets.push(fieldMap.get(name) ?? null)
    }

    const chunkRecords = 4096
    const buf = Buffer.alloc(recLen * chunkRecords)
    let readCount = 0
    while (readCount < numRecords) {
      const toRead = Math.min(chunkRecords, numRecords - readCount)
      const bytesRead = fs.readSync(
        fd,
        buf,
        0,
        toRead * recLen,
        headerLen + readCount * recLen
      )
      const actualRecords = Math.floor(bytesRead / recLen)
      if (actualRecords === 0) break

      for (let i = 0; i < actualRecords; i++) {
        const base = i * recLen
        if (buf[base] !== 0x2a) {
          onRow(decodeDbfRow(buf, base, offsets))
        }
      }
      readCount += actualRecords
    }

    return readCount
  } finally {
    fs.closeSync(fd)
  }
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

function extractMatchingFromZip(
  zipPath: string,
  pattern: RegExp,
  destDir: string
): string[] {
  const listOut = execFileSync(
    "/usr/bin/python3",
    [
      "-c",
      `import sys, zipfile, re, os
zpath, pat, dest = sys.argv[1], re.compile(sys.argv[2]), sys.argv[3]
os.makedirs(dest, exist_ok=True)
with zipfile.ZipFile(zpath) as z:
    for name in z.namelist():
        if pat.search(name):
            out = os.path.join(dest, os.path.basename(name))
            with z.open(name) as src, open(out, "wb") as dst:
                while True:
                    chunk = src.read(1048576)
                    if not chunk:
                        break
                    dst.write(chunk)
            print(out)`,
      zipPath,
      pattern.source,
      destDir,
    ],
    { encoding: "utf8" }
  )

  return listOut
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
}

function parseIntString(raw: string): number | null {
  if (!raw) return null
  const num = Math.round(Number(raw))

  return Number.isSafeInteger(num) && num > 0 ? num : null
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

const cacheDir =
  process.argv.find((a) => a.startsWith("--cache-dir="))?.slice(12) ??
  path.join(process.cwd(), ".cache", "gurs-bulk")
const refresh = process.argv.includes("--refresh")

const stavbeZip = path.join(cacheDir, "KN_SLO_STAVBE_SLO.zip")
const parceleZip = path.join(cacheDir, "KN_SLO_PARCELE_SLO.zip")

await ensureJgpArchive(121, 14, stavbeZip, refresh)
await ensureJgpArchive(122, 25, parceleZip, refresh)

const extractDir = path.join(cacheDir, "extracted")
fs.mkdirSync(extractDir, { recursive: true })

console.warn("Extracting inner zips from KN_SLO_STAVBE_SLO.zip...")
const innerZips = extractMatchingFromZip(
  stavbeZip,
  /(_stavbe_parcele_|_stavbe_2\d{7}\.zip$)/i,
  extractDir
)

const stavbeInnerZip = innerZips.find((p) => /_stavbe_2\d{7}\.zip$/i.test(p))
const spInnerZip = innerZips.find((p) => /_stavbe_parcele_/i.test(p))
if (!stavbeInnerZip || !spInnerZip) {
  throw new Error("Could not find stavbe or stavbe_parcele inner zip")
}

const stavbeDbfs = extractMatchingFromZip(
  stavbeInnerZip,
  /STAVBE_tocka\.dbf$/i,
  extractDir
)
const spDbfs = extractMatchingFromZip(
  spInnerZip,
  /STAVBE_PARCELE_(poligon|tocka)\.dbf$/i,
  extractDir
)

console.warn("Extracting parcel DBFs from KN_SLO_PARCELE_SLO.zip...")
const parcelInnerZips = extractMatchingFromZip(
  parceleZip,
  /parcele.*\.zip$/i,
  extractDir
)
const parcelDbfs: string[] = []
if (parcelInnerZips.length > 0) {
  for (const iz of parcelInnerZips) {
    parcelDbfs.push(
      ...extractMatchingFromZip(iz, /PARCELE_.*\.dbf$/i, extractDir)
    )
  }
} else {
  parcelDbfs.push(
    ...extractMatchingFromZip(parceleZip, /PARCELE_.*\.dbf$/i, extractDir)
  )
}

if (parcelDbfs.length === 0) {
  throw new Error("No PARCELE_*.dbf found in KN_SLO_PARCELE_SLO.zip")
}

console.warn("Loading parcel EID -> (KO_ID, ST_PARCELE) lookup map...")
const parcelMap = new Map<string, string>()
for (const dbf of parcelDbfs) {
  if (/NULL\.dbf$/i.test(dbf)) continue
  streamDbfRecords(
    dbf,
    ["EID_PARCEL", "KO_ID", "ST_PARCELE"],
    ([eid, ko, st]) => {
      if (!eid || !ko || !st) return
      const koNum = parseIntString(ko)
      if (!koNum) return
      parcelMap.set(eid, `${String(koNum)}|${st}`)
    }
  )
}
console.warn(`Loaded ${String(parcelMap.size)} parcels into lookup map.`)

console.warn("Loading building EID -> (KO_ID, ST_STAVBE) lookup map...")
const stavbaMap = new Map<string, string>()
for (const dbf of stavbeDbfs) {
  streamDbfRecords(
    dbf,
    ["EID_STAVBA", "KO_ID", "ST_STAVBE"],
    ([eid, ko, st]) => {
      if (!eid || !st) return
      const koNum = parseIntString(ko)
      const stNum = parseIntString(st)
      if (!koNum || !stNum) return
      stavbaMap.set(eid, `${String(koNum)}|${String(stNum)}`)
    }
  )
}
console.warn(`Loaded ${String(stavbaMap.size)} buildings into lookup map.`)

interface LinkRow {
  stavbaEid: string
  koId: number
  stStavbe: string | null
  parcelEid: string
  parcelNumber: string
  overlapM2: number
}

console.warn("Reading STAVBE_PARCELE DBFs...")
const byBuilding = new Map<string, Map<string, LinkRow>>()
let rawLinks = 0
let unmatchedParcels = 0

for (const dbf of spDbfs) {
  streamDbfRecords(
    dbf,
    ["EID_STAVB0", "EID_PARCEL", "POVRSINA"],
    ([stavbaEid, parcelEid, povrsinaStr]) => {
      rawLinks += 1
      if (!stavbaEid || !parcelEid) return
      const pInfo = parcelMap.get(parcelEid)
      if (!pInfo) {
        unmatchedParcels += 1

        return
      }
      const sep = pInfo.indexOf("|")
      const koId = Number(pInfo.slice(0, sep))
      const parcelNumber = pInfo.slice(sep + 1)

      const sInfo = stavbaMap.get(stavbaEid)
      const stStavbe = sInfo ? sInfo.slice(sInfo.indexOf("|") + 1) : null
      const overlapM2 = Number(povrsinaStr) || 0

      let pMap = byBuilding.get(stavbaEid)
      if (!pMap) {
        pMap = new Map()
        byBuilding.set(stavbaEid, pMap)
      }
      const key = `${String(koId)}|${parcelNumber}`
      const existing = pMap.get(key)
      if (!existing || overlapM2 > existing.overlapM2) {
        pMap.set(key, {
          stavbaEid,
          koId,
          stStavbe,
          parcelEid,
          parcelNumber,
          overlapM2,
        })
      }
    }
  )
}

console.warn(
  `Parsed ${String(rawLinks)} STAVBE_PARCELE rows -> ${String(byBuilding.size)} buildings (unmatchedParcels=${String(unmatchedParcels)})`
)

// Free large maps before DB upload
parcelMap.clear()
stavbaMap.clear()

const require = createRequire(import.meta.url)
const pgPath = require.resolve("pg", {
  paths: [".", "packages/db", "apps/ui"],
})
const { Pool } = require(pgPath) as { Pool: typeof PgPool }
const pool = new Pool({ connectionString: geoUrl })

const BATCH_SIZE = 5000
let inserted = 0

try {
  const client = await pool.connect()
  try {
    await client.query("BEGIN")
    await client.query("TRUNCATE TABLE cadastre.building_parcels")

    let bStavbaEid: string[] = []
    let bKoId: number[] = []
    let bStStavbe: (string | null)[] = []
    let bParcelEid: string[] = []
    let bParcelNumber: string[] = []
    let bOverlap: number[] = []
    let bIsPrimary: boolean[] = []

    const flush = async () => {
      if (bStavbaEid.length === 0) return
      await client.query(
        `INSERT INTO cadastre.building_parcels (
           stavba_eid, ko_id, st_stavbe, parcel_eid, parcel_number, overlap_m2, is_primary
         )
         SELECT * FROM unnest(
           $1::text[], $2::int[], $3::text[], $4::text[], $5::text[], $6::double precision[], $7::boolean[]
         )
         ON CONFLICT (stavba_eid, ko_id, parcel_number) DO UPDATE SET
           st_stavbe = EXCLUDED.st_stavbe,
           parcel_eid = EXCLUDED.parcel_eid,
           overlap_m2 = GREATEST(cadastre.building_parcels.overlap_m2, EXCLUDED.overlap_m2),
           is_primary = cadastre.building_parcels.is_primary OR EXCLUDED.is_primary`,
        [
          bStavbaEid,
          bKoId,
          bStStavbe,
          bParcelEid,
          bParcelNumber,
          bOverlap,
          bIsPrimary,
        ]
      )
      inserted += bStavbaEid.length
      if (inserted % 100_000 === 0) {
        console.warn(`Inserted ${String(inserted)} building_parcels rows...`)
      }
      bStavbaEid = []
      bKoId = []
      bStStavbe = []
      bParcelEid = []
      bParcelNumber = []
      bOverlap = []
      bIsPrimary = []
    }

    for (const pMap of byBuilding.values()) {
      const sorted = Array.from(pMap.values()).sort(
        (a, b) => b.overlapM2 - a.overlapM2
      )
      for (const [i, element] of sorted.entries()) {
        const row = element!
        bStavbaEid.push(row.stavbaEid)
        bKoId.push(row.koId)
        bStStavbe.push(row.stStavbe)
        bParcelEid.push(row.parcelEid)
        bParcelNumber.push(row.parcelNumber)
        bOverlap.push(row.overlapM2)
        bIsPrimary.push(i === 0)
        if (bStavbaEid.length >= BATCH_SIZE) {
          await flush()
        }
      }
    }
    await flush()
    await client.query("COMMIT")
    console.warn(
      `GURS building_parcels ingestion complete: total=${String(inserted)}`
    )
  } catch (err) {
    await client.query("ROLLBACK")
    throw err
  } finally {
    client.release()
  }
} finally {
  await pool.end()
}
