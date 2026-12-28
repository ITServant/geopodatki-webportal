/**
 * Streaming CLI ingest for MOPE EIz (Energetske izkaznice) bulk CSV exports.
 * Does NOT fabricate data or hardcode an unverified remote URL.
 *
 * Usage:
 *   pnpm --filter @repo/worker exec tsx ../../scripts/geo/ingest-mope-eiz.mts --file=/path/to/mope-eiz.csv [--dry-run] [--as-of=YYYY-MM-DD]
 */
import fs from "node:fs"
import readline from "node:readline"

import pg from "pg"

import type { SqlExecutor } from "@itservant/core/worker"

import {
  ingestMopeEizBatch,
  type MopeEizIngestRow,
} from "../../apps/worker/src/s55-etl-ingest.js"

const { Pool } = pg

const BATCH_SIZE = 500

function parseCliArgs(argv: readonly string[]): {
  filePath: string
  dryRun: boolean
  asOf: string | undefined
} {
  let filePath = ""
  let dryRun = false
  let asOf: string | undefined

  for (const arg of argv) {
    if (arg.startsWith("--file=")) {
      filePath = arg.slice("--file=".length).trim()
    } else if (arg === "--dry-run") {
      dryRun = true
    } else if (arg.startsWith("--as-of=")) {
      const val = arg.slice("--as-of=".length).trim()
      if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
        asOf = val
      }
    }
  }

  if (!filePath) {
    throw new Error(
      "Missing required --file=<path> argument pointing to a MOPE EIz CSV export."
    )
  }

  return { filePath, dryRun, asOf }
}

type CsvDelimiter = "," | ";" | "\t"

function detectDelimiter(headerLine: string): CsvDelimiter {
  const counts: [CsvDelimiter, number][] = [
    [";", headerLine.split(";").length - 1],
    ["\t", headerLine.split("\t").length - 1],
    [",", headerLine.split(",").length - 1],
  ]
  counts.sort((a, b) => b[1] - a[1])

  return counts[0]![0]
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = []
  let current = ""
  let inQuotes = false
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"'
        i += 1
      } else {
        inQuotes = !inQuotes
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(current.trim())
      current = ""
    } else {
      current += ch
    }
  }
  out.push(current.trim())

  return out
}

function pickField(
  headerIndex: Map<string, number>,
  values: readonly string[],
  candidates: readonly string[]
): string | null {
  for (const name of candidates) {
    const idx = headerIndex.get(name.toUpperCase())
    if (idx !== undefined) {
      const raw = values[idx]?.trim()
      if (raw) return raw
    }
  }

  return null
}

function parseNullableNumber(raw: string | null): number | null {
  if (!raw) return null
  const normalized = raw.replace(",", ".")
  const n = Number(normalized)

  return Number.isFinite(n) ? n : null
}

function parseNullableInt(raw: string | null): number | null {
  const n = parseNullableNumber(raw)

  return n === null ? null : Math.trunc(n)
}

function mapMopeEizRow(
  headerIndex: Map<string, number>,
  values: readonly string[]
): MopeEizIngestRow | null {
  const eizId = pickField(headerIndex, values, [
    "EIZ_ID",
    "ID_IZKAZNICE",
    "STEVILKA_IZKAZNICE",
    "CERT_ID",
  ])
  const koId = parseNullableInt(
    pickField(headerIndex, values, ["KO_SIFKO", "KO_ID", "SIFRA_KO"])
  )
  const stavbaNum = parseNullableInt(
    pickField(headerIndex, values, ["STEV_ST", "ST_STAVBE", "BUILDING_NUMBER"])
  )
  const energyClass = pickField(headerIndex, values, [
    "ENERGIJSKI_RAZRED",
    "ENERGY_CLASS",
    "RAZRED",
  ])

  if (!eizId || !koId || !stavbaNum || !energyClass) {
    return null
  }

  return {
    eizId,
    koId,
    stavbaNum,
    delStavbeNum: parseNullableInt(
      pickField(headerIndex, values, [
        "STEV_DST",
        "DEL_STAVBE_NUM",
        "ST_DELA_STAVBE",
      ])
    ),
    stavbaEid: pickField(headerIndex, values, ["EID_STAVBA", "STAVBA_EID"]),
    delStavbeEid: pickField(headerIndex, values, [
      "EID_DEL_STAVBE",
      "DEL_STAVBE_EID",
    ]),
    energyClass: energyClass.toUpperCase(),
    heatingDemandKwhM2a: parseNullableNumber(
      pickField(headerIndex, values, [
        "TOPLOTA_OGREVANJE",
        "HEATING_DEMAND_KWH_M2A",
        "QH_ND",
      ])
    ),
    primaryEnergyKwhM2a: parseNullableNumber(
      pickField(headerIndex, values, [
        "PRIMARNA_ENERGIJA",
        "PRIMARY_ENERGY_KWH_M2A",
        "EP",
      ])
    ),
    co2KgM2a: parseNullableNumber(
      pickField(headerIndex, values, ["EMISIJE_CO2", "CO2_KG_M2A", "CO2"])
    ),
    eizType: pickField(headerIndex, values, ["TIP_IZKAZNICE", "EIZ_TYPE"]),
    issuedAt: pickField(headerIndex, values, ["DATUM_IZDAJE", "ISSUED_AT"]),
    validUntil: pickField(headerIndex, values, ["VELJA_DO", "VALID_UNTIL"]),
  }
}

async function main(): Promise<void> {
  const { filePath, dryRun, asOf } = parseCliArgs(process.argv.slice(2))
  if (!fs.existsSync(filePath)) {
    throw new Error(`MOPE EIz file not found: ${filePath}`)
  }

  const rl = readline.createInterface({
    input: fs.createReadStream(filePath, { encoding: "utf8" }),
    crlfDelay: Infinity,
  })

  let headerIndex: Map<string, number> | null = null
  let delimiter: "," | ";" | "\t" = ";"
  let totalRead = 0
  let totalMapped = 0
  let totalUpserted = 0
  let totalMatched = 0
  let batch: MopeEizIngestRow[] = []

  const dbUrl = process.env.DATABASE_URL_GEO?.trim()
  let pool: pg.Pool | null = null
  let geoSql: SqlExecutor | null = null

  if (!dryRun) {
    if (!dbUrl) {
      throw new Error("DATABASE_URL_GEO is required when not using --dry-run.")
    }
    pool = new Pool({ connectionString: dbUrl })
    geoSql = async <T = Record<string, unknown>,>(
      text: string,
      params?: readonly unknown[]
    ) => {
      const res = await pool!.query(text, params as unknown[])

      return res.rows as T[]
    }
  }

  try {
    for await (const rawLine of rl) {
      const line = rawLine.replace(/^\u{FEFF}/u, "").trim()
      if (!line) continue

      if (!headerIndex) {
        delimiter = detectDelimiter(line)
        const headers = splitCsvLine(line, delimiter)
        headerIndex = new Map(headers.map((h, idx) => [h.toUpperCase(), idx]))
        console.log(
          `[mope-eiz-ingest] mode=${dryRun ? "DRY-RUN" : "LIVE"} delimiter=${JSON.stringify(delimiter)} columns=${headers.length}`
        )
        continue
      }

      totalRead += 1
      const values = splitCsvLine(line, delimiter)
      const mapped = mapMopeEizRow(headerIndex, values)
      if (!mapped) continue
      totalMapped += 1

      if (!dryRun && geoSql) {
        batch.push(mapped)
        if (batch.length >= BATCH_SIZE) {
          const res = await ingestMopeEizBatch(geoSql, batch, { asOf })
          totalUpserted += res.upserted
          totalMatched += res.matchedStavba
          batch = []
        }
      }
    }

    if (!dryRun && geoSql && batch.length > 0) {
      const res = await ingestMopeEizBatch(geoSql, batch, { asOf })
      totalUpserted += res.upserted
      totalMatched += res.matchedStavba
    }
  } finally {
    await pool?.end()
  }

  console.log(
    `[mope-eiz-ingest] done read=${totalRead} mapped=${totalMapped} upserted=${totalUpserted} matchedStavba=${totalMatched}`
  )
}

await main()
