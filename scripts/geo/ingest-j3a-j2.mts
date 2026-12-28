/**
 * CLI runner for fail-closed J3A (KN 155, KN 156, KN 124) & J2 (EMV 128, EV 361)
 * GURS JGP dataset ingestion.
 *
 * Usage:
 *   pnpm --filter @repo/worker exec tsx ../../scripts/geo/ingest-j3a-j2.mts --dry-run --only=kn155,kn156,kn124,emv128,ev361
 *   pnpm --filter @repo/worker exec tsx ../../scripts/geo/ingest-j3a-j2.mts --only=kn155,kn156,kn124,emv128 --cache-dir=/var/tmp/gurs-j3a-j2
 *   pnpm --filter @repo/worker exec tsx ../../scripts/geo/ingest-j3a-j2.mts --only=ev361 --cache-dir=/var/tmp/gurs-j3a-j2
 *
 * Safety:
 *   - Wrapped in executeFailClosedPipelineRun() (aborts before swap on >20% row drop).
 *   - EV 361 streams ONLY allowlisted CSVs (PARCELA, PARC_ENOTA, DEL_STAVBE_ENOTA, SIF_MODEL)
 *     via `unzip -p`; OSEBA and LASTNIK_POVEZANIH_PARCEL are never extracted to disk
 *     or parsed (ZKN 126 / ZVOP-2).
 */
import { execFileSync, spawn } from "node:child_process"
import fs from "node:fs"
import { createRequire } from "node:module"
import os from "node:os"
import path from "node:path"
import readline from "node:readline"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import type { ReadableStream as NodeWebReadableStream } from "node:stream/web"

import type { SqlExecutor } from "@itservant/core/worker"

import {
  buildCsvHeaderIndex,
  classifyEv361Entry,
  createAsyncBatchFlusher,
  detectCsvDelimiter,
  EMV_128_REF_DATE,
  EV361_ALLOWED_TABLES,
  EV361_STAGE_BATCH_SIZE,
  EV_361_REF_DATE,
  extractEmv128ModelCode,
  ingestEmv128Zones,
  ingestEv361FromStaging,
  ingestKn124Boniteta,
  ingestKn155SubdivisionConsentZones,
  ingestKn156RegimeZones,
  insertEv361DelStavbeBatch,
  insertEv361DelStavbeEnotaBatch,
  insertEv361ParcEnotaBatch,
  insertEv361ParcelaBatch,
  insertEv361StaParBatch,
  insertEv361StavbaBatch,
  J3A_J2_ENDPOINTS,
  JGP_REFERER,
  mapEmv128Feature,
  mapEv361DelStavbeCsvRow,
  mapEv361DelStavbeEnotaCsvRow,
  mapEv361ParcEnotaCsvRow,
  mapEv361ParcelCsvRow,
  mapEv361StaParCsvRow,
  mapEv361StavbaCsvRow,
  mapKn124Feature,
  mapKn155Feature,
  mapKn156Feature,
  parseCsvLine,
  readShapefileRecords,
  shouldSkipKn124Shapefile,
  type Emv128Record,
  type Ev361DelStavbeEnotaRow,
  type Ev361DelStavbeRow,
  type Ev361ParcEnotaRow,
  type Ev361ParcelRow,
  type Ev361StaParRow,
  type Ev361StavbaRow,
  type J3aJ2DatasetKey,
  type Kn124Record,
  type Kn155Record,
  type Kn156Record,
} from "../../apps/worker/src/j3a-j2-ingest.js"
import type { PipelineRunResult } from "../../apps/worker/src/s51-etl-ingest.js"

interface PgClientLike {
  query: <T = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[]
  ) => Promise<{ rows: T[] }>
  release: () => void
}

interface PgPoolLike {
  connect: () => Promise<PgClientLike>
  end: () => Promise<void>
}

interface PgModuleLike {
  Pool: new (config: {
    connectionString: string
    connectionTimeoutMillis: number
    query_timeout: number
    statement_timeout: number
    idle_in_transaction_session_timeout: number
  }) => PgPoolLike
}

const requireFromHere = createRequire(import.meta.url)

function createIngestPgPool(connectionString: string): PgPoolLike {
  const resolved = requireFromHere.resolve("pg", {
    paths: [path.resolve(import.meta.dirname, "../../packages/db")],
  })
  const pgMod = requireFromHere(resolved) as PgModuleLike

  return new pgMod.Pool({
    connectionString,
    connectionTimeoutMillis: 30_000,
    query_timeout: 0,
    statement_timeout: 0,
    idle_in_transaction_session_timeout: 0,
  })
}

const UNZIP_BIN = fs.existsSync("/usr/bin/unzip")
  ? "/usr/bin/unzip"
  : "/bin/unzip"

const ALL_DATASETS: readonly J3aJ2DatasetKey[] = [
  "kn155",
  "kn156",
  "kn124",
  "emv128",
  "ev361",
]

function parseArgs(argv: readonly string[]): {
  dryRun: boolean
  swapOnly: boolean
  only: J3aJ2DatasetKey[]
  cacheDir: string
  datumStanja: string | null
} {
  let dryRun = false
  let swapOnly = false
  let only: J3aJ2DatasetKey[] = [...ALL_DATASETS]
  let cacheDir = path.join(os.tmpdir(), "gurs-j3a-j2")
  let datumStanja: string | null = null

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (arg === "--dry-run") {
      dryRun = true
    } else if (arg === "--swap-only") {
      swapOnly = true
    } else if (arg.startsWith("--only=")) {
      const requested = arg
        .slice("--only=".length)
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
      const invalid = requested.filter(
        (k) => !(ALL_DATASETS as readonly string[]).includes(k)
      )
      if (invalid.length > 0) {
        throw new Error(
          `Unknown dataset(s) in --only: ${invalid.join(", ")}. Allowed: ${ALL_DATASETS.join(", ")}`
        )
      }
      only = requested as J3aJ2DatasetKey[]
    } else if (arg.startsWith("--cache-dir=")) {
      cacheDir = arg.slice("--cache-dir=".length).trim()
    } else if (arg.startsWith("--datum-stanja=")) {
      datumStanja = validateDatumStanja(arg.slice("--datum-stanja=".length))
    } else if (arg === "--datum-stanja") {
      const next = argv[i + 1]
      if (!next || next.startsWith("--")) {
        throw new Error("--datum-stanja requires a YYYY-MM-DD value")
      }
      datumStanja = validateDatumStanja(next)
      i++
    }
  }

  return { dryRun, swapOnly, only, cacheDir, datumStanja }
}

function validateDatumStanja(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw new Error(`Invalid --datum-stanja "${trimmed}". Expected YYYY-MM-DD.`)
  }

  return trimmed
}

/**
 * Extracts an explicit GURS YYYYMMDD date from an archive's internal entry
 * names (e.g. `KN_SLO_OMEJITVE_omejitve_parcel_20261226.zip` -> `2026-12-26`).
 * Returns `null` if no unambiguous date token is present — never fabricates one.
 */
function extractArchiveDatumStanja(archivePath: string): string | null {
  try {
    const entries = listZipEntries(archivePath)
    for (const entry of entries) {
      const match = /_(\d{4})(\d{2})(\d{2})(?:\.[a-z0-9]+)?$/i.exec(
        path.basename(entry)
      )
      if (match) {
        const iso = `${match[1]}-${match[2]}-${match[3]}`
        const m = Number(match[2])
        const d = Number(match[3])
        if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
          return iso
        }
      }
    }
  } catch {
    return null
  }

  return null
}

async function resolveSignedUrl(metaUrl: string): Promise<string> {
  const res = await fetch(metaUrl, {
    headers: {
      "User-Agent": "Mozilla/5.0",
      Referer: JGP_REFERER,
    },
    signal: AbortSignal.timeout(30_000),
  })
  if (!res.ok) {
    throw new Error(`JGP metadata HTTP ${String(res.status)} for ${metaUrl}`)
  }
  const data = (await res.json()) as { url?: unknown }
  if (typeof data.url !== "string" || data.url.length === 0) {
    throw new Error(
      `Missing signed download url in JGP response for ${metaUrl}`
    )
  }

  return data.url
}

async function ensureArchiveDownloaded(
  key: J3aJ2DatasetKey,
  archivePath: string
): Promise<void> {
  if (fs.existsSync(archivePath) && fs.statSync(archivePath).size > 0) {
    console.log(`[live] ${key}: reusing cached archive -> ${archivePath}`)

    return
  }
  const signedUrl = await resolveSignedUrl(J3A_J2_ENDPOINTS[key])
  console.log(`[live] ${key}: downloading -> ${archivePath}`)
  const res = await fetch(signedUrl, {
    headers: { "User-Agent": "Mozilla/5.0", Referer: JGP_REFERER },
    signal: AbortSignal.timeout(600_000),
  })
  if (!res.ok || !res.body) {
    throw new Error(`Download failed for ${key}: HTTP ${String(res.status)}`)
  }
  const tmpPath = `${archivePath}.part`
  await pipeline(
    Readable.fromWeb(res.body as unknown as NodeWebReadableStream),
    fs.createWriteStream(tmpPath)
  )
  fs.renameSync(tmpPath, archivePath)
}

function listZipEntries(zipPath: string): string[] {
  const out = execFileSync(UNZIP_BIN, ["-Z1", zipPath], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  })

  return out
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
}

function extractArchiveRecursively(zipPath: string, targetDir: string): void {
  fs.rmSync(targetDir, { recursive: true, force: true })
  fs.mkdirSync(targetDir, { recursive: true })
  execFileSync(UNZIP_BIN, ["-o", "-q", zipPath, "-d", targetDir], {
    stdio: "inherit",
  })

  const queue: string[] = [targetDir]
  const seenZips = new Set<string>()
  while (queue.length > 0) {
    const dir = queue.shift()
    if (!dir) continue
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        queue.push(fullPath)
      } else if (
        entry.isFile() &&
        entry.name.toLowerCase().endsWith(".zip") &&
        !seenZips.has(fullPath)
      ) {
        seenZips.add(fullPath)
        const nestedDir = path.join(
          dir,
          entry.name.replace(/\.zip$/i, "_extracted")
        )
        fs.mkdirSync(nestedDir, { recursive: true })
        execFileSync(UNZIP_BIN, ["-o", "-q", fullPath, "-d", nestedDir], {
          stdio: "inherit",
        })
        queue.push(nestedDir)
      }
    }
  }
}

function findShapefiles(rootDir: string): string[] {
  const found: string[] = []
  const stack: string[] = [rootDir]
  while (stack.length > 0) {
    const dir = stack.pop()
    if (!dir) continue
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        stack.push(fullPath)
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".shp")) {
        found.push(fullPath)
      }
    }
  }

  return found.sort((a, b) => a.localeCompare(b))
}

function findSiblingDbf(shpPath: string): string {
  const exact = shpPath.replace(/\.shp$/i, ".dbf")
  if (fs.existsSync(exact)) return exact
  const upper = shpPath.replace(/\.shp$/i, ".DBF")
  if (fs.existsSync(upper)) return upper
  throw new Error(`Missing sibling .dbf for shapefile ${shpPath}`)
}

const EV361_PROGRESS_INTERVAL = 250_000

async function streamZipCsvEntry(
  zipPath: string,
  entryName: string,
  onRow: (
    headerIndex: ReadonlyMap<string, number>,
    values: readonly string[]
  ) => void | Promise<void>
): Promise<number> {
  const child = spawn(UNZIP_BIN, ["-p", zipPath, entryName], {
    stdio: ["ignore", "pipe", "pipe"],
  })
  // Attach exit/error listeners immediately after spawn so we never miss a
  // `close` event that fires before `for await (const line of rl)` finishes.
  const exitPromise = new Promise<number | null>((resolve, reject) => {
    child.once("error", reject)
    child.once("close", (code) => {
      resolve(code)
    })
  })
  let stderr = ""
  child.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString("utf8")
  })

  const rl = readline.createInterface({
    input: child.stdout,
    crlfDelay: Infinity,
  })

  let delimiter: string | null = null
  let headerIndex: Map<string, number> | null = null
  let rowCount = 0
  let streamFailed = false

  console.log(`[live] ev361: streaming ${entryName} ...`)
  try {
    for await (const line of rl) {
      if (line.length === 0) continue
      if (delimiter === null || headerIndex === null) {
        delimiter = detectCsvDelimiter(line)
        headerIndex = buildCsvHeaderIndex(parseCsvLine(line, delimiter))
        continue
      }
      const values = parseCsvLine(line, delimiter)
      await onRow(headerIndex, values)
      rowCount += 1
      if (rowCount % EV361_PROGRESS_INTERVAL === 0) {
        console.log(
          `[live] ev361: ${entryName} processed ${String(rowCount)} rows...`
        )
      }
    }
  } catch (err) {
    streamFailed = true
    rl.close()
    if (child.exitCode === null) {
      child.kill("SIGTERM")
    }
    throw err
  } finally {
    if (streamFailed) {
      try {
        await exitPromise
      } catch {
        // Original stream error takes precedence.
      }
    }
  }

  const exitCode = child.exitCode === null ? await exitPromise : child.exitCode
  if (exitCode !== 0) {
    throw new Error(
      `unzip -p failed for ${entryName} (code ${String(exitCode)}): ${stderr.trim()}`
    )
  }
  console.log(`[live] ev361: finished ${entryName} (${String(rowCount)} rows)`)

  return rowCount
}

const logger = {
  info: (msg: string, meta?: Record<string, unknown>) => {
    console.log(`[live] ${msg}`, meta ? JSON.stringify(meta) : "")
  },
  warn: (msg: string, meta?: Record<string, unknown>) => {
    console.warn(`[live] ${msg}`, meta ? JSON.stringify(meta) : "")
  },
  error: (msg: string, meta?: Record<string, unknown>) => {
    console.error(`[live] ${msg}`, meta ? JSON.stringify(meta) : "")
  },
}

function logPipelineResult(
  key: J3aJ2DatasetKey,
  result: PipelineRunResult
): void {
  console.log(
    `[result] ${key}: runId=${result.runId} status=${result.status} prevRowCount=${String(result.prevRowCount)} rowCount=${String(result.rowCount)} swapped=${String(result.swapped)}`
  )
  if (result.errorText) {
    console.error(`[result] ${key}: ${result.errorText}`)
  }
}

async function runKn155(
  geoSql: SqlExecutor,
  archivePath: string,
  extractDir: string,
  datumStanja: string | null
): Promise<PipelineRunResult> {
  extractArchiveRecursively(archivePath, extractDir)
  const shapefiles = findShapefiles(extractDir)
  const records: Kn155Record[] = []
  for (const shp of shapefiles) {
    await readShapefileRecords(shp, findSiblingDbf(shp), (props, geomWkt) => {
      const rec = mapKn155Feature(props, geomWkt)
      if (rec) records.push(rec)
    })
  }
  const resolvedDatumStanja =
    datumStanja ?? extractArchiveDatumStanja(archivePath)
  console.log(
    `[live] kn155: parsed ${String(records.length)} polygon records from ${String(shapefiles.length)} shapefile(s) (datum_stanja=${resolvedDatumStanja ?? "null"})`
  )

  return ingestKn155SubdivisionConsentZones(geoSql, {
    records,
    datumStanja: resolvedDatumStanja,
    logger,
  })
}

async function runKn156(
  geoSql: SqlExecutor,
  archivePath: string,
  extractDir: string,
  datumStanja: string | null
): Promise<PipelineRunResult> {
  extractArchiveRecursively(archivePath, extractDir)
  const shapefiles = findShapefiles(extractDir)
  const records: Kn156Record[] = []
  for (const shp of shapefiles) {
    await readShapefileRecords(shp, findSiblingDbf(shp), (props, geomWkt) => {
      const rec = mapKn156Feature(props, geomWkt)
      if (rec) records.push(rec)
    })
  }
  const resolvedDatumStanja =
    datumStanja ?? extractArchiveDatumStanja(archivePath)
  console.log(
    `[live] kn156: parsed ${String(records.length)} regime records from ${String(shapefiles.length)} shapefile(s) (datum_stanja=${resolvedDatumStanja ?? "null"})`
  )

  return ingestKn156RegimeZones(geoSql, {
    records,
    datumStanja: resolvedDatumStanja,
    logger,
  })
}

async function runKn124(
  geoSql: SqlExecutor,
  archivePath: string,
  extractDir: string,
  datumStanja: string | null
): Promise<PipelineRunResult> {
  extractArchiveRecursively(archivePath, extractDir)
  const allShapefiles = findShapefiles(extractDir)
  const shapefiles = allShapefiles.filter(
    (s) => !shouldSkipKn124Shapefile(path.basename(s))
  )
  const skippedCount = allShapefiles.length - shapefiles.length
  const records: Kn124Record[] = []
  for (const shp of shapefiles) {
    await readShapefileRecords(shp, findSiblingDbf(shp), (props, geomWkt) => {
      const rec = mapKn124Feature(props, geomWkt)
      if (rec) records.push(rec)
    })
  }
  const resolvedDatumStanja =
    datumStanja ?? extractArchiveDatumStanja(archivePath)
  console.log(
    `[live] kn124: parsed ${String(records.length)} boniteta polygons (skipped ${String(skippedCount)} line shapefile(s), datum_stanja=${resolvedDatumStanja ?? "null"})`
  )

  return ingestKn124Boniteta(geoSql, {
    records,
    datumStanja: resolvedDatumStanja,
    logger,
  })
}

async function runEmv128(
  geoSql: SqlExecutor,
  archivePath: string,
  extractDir: string,
  datumStanja: string | null
): Promise<PipelineRunResult> {
  extractArchiveRecursively(archivePath, extractDir)
  const shapefiles = findShapefiles(extractDir)
  const records: Emv128Record[] = []
  for (const shp of shapefiles) {
    const modelCode = extractEmv128ModelCode(shp)
    await readShapefileRecords(shp, findSiblingDbf(shp), (props, geomWkt) => {
      const rec = mapEmv128Feature(props, geomWkt, modelCode, EMV_128_REF_DATE)
      if (rec) records.push(rec)
    })
  }
  console.log(
    `[live] emv128: parsed ${String(records.length)} valuation zone polygons from ${String(shapefiles.length)} model shapefile(s)`
  )

  return ingestEmv128Zones(geoSql, {
    records,
    datumStanja: datumStanja ?? EMV_128_REF_DATE,
    logger,
  })
}

async function streamEv361TableEntry(
  geoSql: SqlExecutor,
  archivePath: string,
  entry: string,
  table: (typeof EV361_ALLOWED_TABLES)[number]
): Promise<{
  parcelaDelta: number
  parcEnotaDelta: number
  delStavbeDelta: number
  sifModelDelta: number
}> {
  switch (table) {
    case "PARCELA": {
      const flusher = createAsyncBatchFlusher<Ev361ParcelRow>(
        EV361_STAGE_BATCH_SIZE,
        async (batch) => {
          await insertEv361ParcelaBatch(geoSql, batch)
        }
      )
      await streamZipCsvEntry(
        archivePath,
        entry,
        async (headerIndex, values) => {
          const row = mapEv361ParcelCsvRow(headerIndex, values)
          if (row) await flusher.push(row)
        }
      )
      await flusher.flush()

      return {
        parcelaDelta: flusher.totalFlushed(),
        parcEnotaDelta: 0,
        delStavbeDelta: 0,
        sifModelDelta: 0,
      }
    }
    case "PARC_ENOTA": {
      const flusher = createAsyncBatchFlusher<Ev361ParcEnotaRow>(
        EV361_STAGE_BATCH_SIZE,
        async (batch) => {
          await insertEv361ParcEnotaBatch(geoSql, batch)
        }
      )
      await streamZipCsvEntry(
        archivePath,
        entry,
        async (headerIndex, values) => {
          const row = mapEv361ParcEnotaCsvRow(headerIndex, values)
          if (row) await flusher.push(row)
        }
      )
      await flusher.flush()

      return {
        parcelaDelta: 0,
        parcEnotaDelta: flusher.totalFlushed(),
        delStavbeDelta: 0,
        sifModelDelta: 0,
      }
    }
    case "STAVBA": {
      const flusher = createAsyncBatchFlusher<Ev361StavbaRow>(
        EV361_STAGE_BATCH_SIZE,
        async (batch) => {
          await insertEv361StavbaBatch(geoSql, batch)
        }
      )
      await streamZipCsvEntry(
        archivePath,
        entry,
        async (headerIndex, values) => {
          const row = mapEv361StavbaCsvRow(headerIndex, values)
          if (row) await flusher.push(row)
        }
      )
      await flusher.flush()

      return {
        parcelaDelta: 0,
        parcEnotaDelta: 0,
        delStavbeDelta: 0,
        sifModelDelta: 0,
      }
    }
    case "DEL_STAVBE": {
      const flusher = createAsyncBatchFlusher<Ev361DelStavbeRow>(
        EV361_STAGE_BATCH_SIZE,
        async (batch) => {
          await insertEv361DelStavbeBatch(geoSql, batch)
        }
      )
      await streamZipCsvEntry(
        archivePath,
        entry,
        async (headerIndex, values) => {
          const row = mapEv361DelStavbeCsvRow(headerIndex, values)
          if (row) await flusher.push(row)
        }
      )
      await flusher.flush()

      return {
        parcelaDelta: 0,
        parcEnotaDelta: 0,
        delStavbeDelta: 0,
        sifModelDelta: 0,
      }
    }
    case "STA_PAR": {
      const flusher = createAsyncBatchFlusher<Ev361StaParRow>(
        EV361_STAGE_BATCH_SIZE,
        async (batch) => {
          await insertEv361StaParBatch(geoSql, batch)
        }
      )
      await streamZipCsvEntry(
        archivePath,
        entry,
        async (headerIndex, values) => {
          const row = mapEv361StaParCsvRow(headerIndex, values)
          if (row) await flusher.push(row)
        }
      )
      await flusher.flush()

      return {
        parcelaDelta: 0,
        parcEnotaDelta: 0,
        delStavbeDelta: 0,
        sifModelDelta: 0,
      }
    }
    case "DEL_STAVBE_ENOTA": {
      const flusher = createAsyncBatchFlusher<Ev361DelStavbeEnotaRow>(
        EV361_STAGE_BATCH_SIZE,
        async (batch) => {
          await insertEv361DelStavbeEnotaBatch(geoSql, batch)
        }
      )
      await streamZipCsvEntry(
        archivePath,
        entry,
        async (headerIndex, values) => {
          const row = mapEv361DelStavbeEnotaCsvRow(headerIndex, values)
          if (row) await flusher.push(row)
        }
      )
      await flusher.flush()

      return {
        parcelaDelta: 0,
        parcEnotaDelta: 0,
        delStavbeDelta: flusher.totalFlushed(),
        sifModelDelta: 0,
      }
    }
    case "SIF_MODEL": {
      const count = await streamZipCsvEntry(archivePath, entry, () => {
        // Reference model code list validated via stream.
      })

      return {
        parcelaDelta: 0,
        parcEnotaDelta: 0,
        delStavbeDelta: 0,
        sifModelDelta: count,
      }
    }
  }
}

async function runDataset(
  key: J3aJ2DatasetKey,
  geoSql: SqlExecutor,
  archivePath: string,
  extractDir: string,
  datumStanja: string | null,
  swapOnly: boolean
): Promise<PipelineRunResult> {
  switch (key) {
    case "kn155":
      return runKn155(geoSql, archivePath, extractDir, datumStanja)
    case "kn156":
      return runKn156(geoSql, archivePath, extractDir, datumStanja)
    case "kn124":
      return runKn124(geoSql, archivePath, extractDir, datumStanja)
    case "emv128":
      return runEmv128(geoSql, archivePath, extractDir, datumStanja)
    case "ev361":
      return runEv361(geoSql, archivePath, datumStanja, swapOnly)
  }
}

async function runEv361(
  geoSql: SqlExecutor,
  archivePath: string,
  datumStanja: string | null,
  swapOnly: boolean
): Promise<PipelineRunResult> {
  if (swapOnly) {
    console.log(
      "[live] ev361: --swap-only enabled; skipping ZIP streaming and running PostgreSQL swap on existing staging tables"
    )

    return ingestEv361FromStaging(geoSql, {
      refDate: EV_361_REF_DATE,
      datumStanja: datumStanja ?? EV_361_REF_DATE,
      logger,
      swapOnly: true,
      stageData: async () => {},
    })
  }
  const entries = listZipEntries(archivePath)
  const allowed: {
    entry: string
    table: (typeof EV361_ALLOWED_TABLES)[number]
  }[] = []
  const skipped: string[] = []

  for (const entry of entries) {
    if (!entry.toLowerCase().endsWith(".csv")) continue
    const table = classifyEv361Entry(entry)
    if (table) {
      allowed.push({ entry, table })
    } else {
      skipped.push(entry)
    }
  }

  console.log(
    `[live] ev361: allowed CSV entries=${String(allowed.length)} skipped CSV entries=${String(skipped.length)}`
  )
  for (const item of allowed) {
    console.log(`[live] ev361 ALLOW -> ${item.table}: ${item.entry}`)
  }
  for (const name of skipped) {
    console.log(`[live] ev361 SKIP (ZKN 126 / allowlist): ${name}`)
  }

  return ingestEv361FromStaging(geoSql, {
    refDate: EV_361_REF_DATE,
    datumStanja: datumStanja ?? EV_361_REF_DATE,
    logger,
    stageData: async () => {
      let parcelaCount = 0
      let parcEnotaCount = 0
      let delStavbeCount = 0
      let sifModelCount = 0

      for (const { entry, table } of allowed) {
        const deltas = await streamEv361TableEntry(
          geoSql,
          archivePath,
          entry,
          table
        )
        parcelaCount += deltas.parcelaDelta
        parcEnotaCount += deltas.parcEnotaDelta
        delStavbeCount += deltas.delStavbeDelta
        sifModelCount += deltas.sifModelDelta
      }

      console.log(
        `[live] ev361: staged PARCELA=${String(parcelaCount)} PARC_ENOTA=${String(parcEnotaCount)} DEL_STAVBE_ENOTA=${String(delStavbeCount)} SIF_MODEL=${String(sifModelCount)} (batchSize=${String(EV361_STAGE_BATCH_SIZE)})`
      )
    },
  })
}

async function main(): Promise<void> {
  const { dryRun, swapOnly, only, cacheDir, datumStanja } = parseArgs(
    process.argv.slice(2)
  )
  fs.mkdirSync(cacheDir, { recursive: true })

  console.log(
    `[j3a-j2-ingest] mode=${dryRun ? "DRY-RUN" : swapOnly ? "SWAP-ONLY" : "LIVE"} only=${only.join(",")} cacheDir=${cacheDir}`
  )
  console.log(
    `[j3a-j2-ingest] EV 361 strict allowlist: ${EV361_ALLOWED_TABLES.join(", ")}`
  )

  if (dryRun) {
    for (const key of only) {
      const archivePath = path.join(cacheDir, `${key}.zip`)
      const signed = await resolveSignedUrl(J3A_J2_ENDPOINTS[key])
      console.log(
        `[dry-run] ${key}: resolved signed URL (${signed.slice(0, 72)}...) -> ${archivePath}`
      )
    }

    return
  }

  const dbUrl =
    process.env.DATABASE_URL_GEO?.trim() || process.env.DATABASE_URL?.trim()
  if (!dbUrl) {
    throw new Error(
      "DATABASE_URL_GEO (or DATABASE_URL) must be set for live ingest."
    )
  }

  const geoPool = createIngestPgPool(dbUrl)
  const geoClient = await geoPool.connect()

  const geoSql: SqlExecutor = async <T = Record<string, unknown>,>(
    text: string,
    params?: readonly unknown[]
  ) => {
    const res = await geoClient.query<T>(text, params)

    return res.rows
  }

  let hasFailure = false
  try {
    for (const key of only) {
      const archivePath = path.join(cacheDir, `${key}.zip`)
      const extractDir = path.join(cacheDir, "extracted", key)
      if (!(swapOnly && key === "ev361")) {
        await ensureArchiveDownloaded(key, archivePath)
      }

      const result = await runDataset(
        key,
        geoSql,
        archivePath,
        extractDir,
        datumStanja,
        swapOnly
      )

      logPipelineResult(key, result)
      if (result.status !== "swapped") {
        hasFailure = true
      }
    }
  } finally {
    geoClient.release()
    await geoPool.end()
  }

  if (hasFailure) {
    process.exitCode = 1
  }
}

try {
  await main()
} catch (err: unknown) {
  console.error(
    "[j3a-j2-ingest] failed:",
    err instanceof Error ? err.message : String(err)
  )
  process.exitCode = 1
}
