#!/usr/bin/env node
/**
 * Standalone idempotent CLI script for bulk GURS ETN KNP CSV/ZIP ingestion.
 *
 * Usage:
 *   node scripts/ingest-gurs-etn.mjs --file <path.zip|path.csv> [--dry-run] [--max-age-months 36] [--as-of YYYY-MM-DD]
 *   node scripts/ingest-gurs-etn.mjs --dir <directory> [--dry-run]
 *   GURS_ETN_ZIP_URL=https://... node scripts/ingest-gurs-etn.mjs [--dry-run]
 *
 * Reads DATABASE_URL_GEO (and optional DATABASE_URL_APP for core.cron_state).
 */
import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import fs from "node:fs"
import { createRequire } from "node:module"
import os from "node:os"
import path from "node:path"
import readline from "node:readline"
import { pathToFileURL } from "node:url"

export const ETN_BATCH_SIZE = 1000

function loadEnvIfNeeded() {
  if (process.env.DATABASE_URL_GEO) return
  const envPath = path.resolve(process.cwd(), ".env")
  if (!fs.existsSync(envPath)) return
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/)
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue
    const eq = trimmed.indexOf("=")
    const key = trimmed.slice(0, eq).trim()
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "")
    if (!process.env[key]) {
      process.env[key] = val
    }
  }
}

export function parseSlovenianNumber(raw) {
  if (raw === null || raw === undefined) return null
  let str = String(raw).trim().replaceAll(/\s+/g, "")
  if (str.length === 0) return null
  const hasComma = str.includes(",")
  const hasDot = str.includes(".")
  if (hasComma && hasDot) {
    if (str.lastIndexOf(",") > str.lastIndexOf(".")) {
      str = str.replaceAll(".", "").replace(",", ".")
    } else {
      str = str.replaceAll(",", "")
    }
  } else if (hasComma) {
    str = str.replace(",", ".")
  }
  const n = Number(str)
  return Number.isFinite(n) ? n : null
}

export function parseOptionalInt(raw) {
  const n = parseSlovenianNumber(raw)
  return n !== null ? Math.trunc(n) : null
}

export function normalizeEtnDate(raw) {
  const trimmed = String(raw ?? "").trim()
  if (!trimmed) return null
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed)
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`
  }
  const slMatch = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(trimmed)
  if (slMatch) {
    return `${slMatch[3]}-${slMatch[2].padStart(2, "0")}-${slMatch[1].padStart(2, "0")}`
  }
  return null
}

export function splitCsvLine(line, sep) {
  const out = []
  let cur = ""
  let inQuotes = false
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"'
        i += 1
      } else {
        inQuotes = !inQuotes
      }
    } else if (ch === sep && !inQuotes) {
      out.push(cur.trim())
      cur = ""
    } else {
      cur += ch
    }
  }
  out.push(cur.trim())
  return out
}

export function resolveEtnHeaderIndices(headerLine) {
  const cleanHeader = headerLine.replace(/^\uFEFF/, "")
  const sep = cleanHeader.includes(";") ? ";" : ","
  const headers = splitCsvLine(cleanHeader, sep).map((h) =>
    h.replaceAll(/^"|"$/g, "").trim().toLowerCase()
  )
  const idx = (names) =>
    headers.findIndex((h) => names.some((n) => h === n || h.includes(n)))

  return {
    sep,
    iId: idx(["id_posla", "external_tx_id", "tx_id"]),
    iMarket: idx(["trznost_posla", "trzna_vrednost", "is_market", "trznost"]),
    iSingle: idx(["en_del", "is_single_unit", "stevilo_delov"]),
    iRelated: idx(["nepovezani", "is_non_related_party", "povezane_osebe"]),
    iPropType: idx([
      "vrsta_dela_stavbe",
      "vrsta_nepremicnine",
      "property_type",
      "vrsta_posla",
    ]),
    iBldType: idx(["vrsta_stavbe", "building_type"]),
    iDistrict: idx([
      "ime_obcine",
      "obcina",
      "statisticna_cetrt",
      "statistical_district",
    ]),
    iKo: idx(["sifra_ko", "ko_id"]),
    iYear: idx(["leto_izgradnje_stavbe", "leto_izgradnje", "year_built"]),
    iNet: idx([
      "prodana_povrsina",
      "povrsina_dela_stavbe",
      "neto_povrsina",
      "area_net_m2",
    ]),
    iUsable: idx(["uporabna_povrsina", "area_usable_m2"]),
    iAmount: idx([
      "pogodbena_cena_odskodnina",
      "pogodbena_cena",
      "price_eur",
    ]),
    iAncillary: idx(["pridruzeni_deli", "has_bundled_ancillary"]),
    iAncPrice: idx(["cena_pridruzenih", "ancillary_price_eur"]),
    iDate: idx(["datum_sklenitve_pogodbe", "datum_sklenitve", "contract_date"]),
    iX: idx(["e_centroid", "centroid_x", "d96_x", "e_d96", "x_d96"]),
    iY: idx(["n_centroid", "centroid_y", "d96_y", "n_d96", "y_d96"]),
  }
}

export function parseEtnSaleRow(line, h, cutoffIso) {
  const cols = splitCsvLine(line, h.sep)
  const externalTxId = cols[h.iId === -1 ? 0 : h.iId] ?? ""
  const amountEur =
    h.iAmount !== -1 ? parseSlovenianNumber(cols[h.iAmount]) : null
  const contractDate =
    h.iDate !== -1 ? normalizeEtnDate(cols[h.iDate] ?? "") : null
  const d96X = h.iX !== -1 ? parseSlovenianNumber(cols[h.iX]) : null
  const d96Y = h.iY !== -1 ? parseSlovenianNumber(cols[h.iY]) : null

  if (
    !externalTxId ||
    amountEur === null ||
    amountEur <= 0 ||
    !contractDate ||
    (cutoffIso && contractDate < cutoffIso) ||
    d96X === null ||
    d96Y === null
  ) {
    return null
  }

  const rawMarket = (h.iMarket !== -1 ? cols[h.iMarket] ?? "1" : "1").toLowerCase()
  const isMarket =
    h.iMarket === -1 || rawMarket === "1" || rawMarket === "true" || rawMarket === "da"
  const rawSingle = h.iSingle !== -1 ? cols[h.iSingle] ?? "1" : "1"
  const isSingleUnit =
    h.iSingle === -1 ||
    rawSingle === "1" ||
    rawSingle.toLowerCase() === "true" ||
    rawSingle.toLowerCase() === "da"
  const rawRelated = (
    h.iRelated !== -1 ? cols[h.iRelated] ?? "true" : "true"
  ).toLowerCase()
  const isNonRelatedParty =
    h.iRelated === -1 ||
    (rawRelated !== "false" && rawRelated !== "0" && rawRelated !== "povezana")

  if (!isMarket || !isSingleUnit || !isNonRelatedParty) {
    return null
  }

  const areaNetM2 = h.iNet !== -1 ? parseSlovenianNumber(cols[h.iNet]) : null
  const areaUsableM2 =
    h.iUsable !== -1 ? parseSlovenianNumber(cols[h.iUsable]) : null
  const hasBundledAncillary =
    h.iAncillary !== -1 &&
    ["1", "true", "da"].includes((cols[h.iAncillary] ?? "").toLowerCase())
  const ancillaryPriceEur =
    h.iAncPrice !== -1 ? parseSlovenianNumber(cols[h.iAncPrice]) : null

  const areaForUnitPrice = areaUsableM2 ?? areaNetM2
  const netAmount =
    hasBundledAncillary && ancillaryPriceEur
      ? Math.max(1, amountEur - ancillaryPriceEur)
      : amountEur
  const priceEurM2 =
    areaForUnitPrice && areaForUnitPrice > 0
      ? Math.round((netAmount / areaForUnitPrice) * 100) / 100
      : null

  if (priceEurM2 === null || !Number.isFinite(priceEurM2) || priceEurM2 <= 0) {
    return null
  }

  return {
    externalTxId,
    propertyType: (h.iPropType !== -1 ? cols[h.iPropType] : "") || "stanovanje",
    buildingType: h.iBldType !== -1 ? cols[h.iBldType] || null : null,
    statisticalDistrict: h.iDistrict !== -1 ? cols[h.iDistrict] || null : null,
    koId: h.iKo !== -1 ? parseOptionalInt(cols[h.iKo]) : null,
    yearBuilt: h.iYear !== -1 ? parseOptionalInt(cols[h.iYear]) : null,
    areaNetM2,
    areaUsableM2,
    priceEur: amountEur,
    priceEurM2,
    hasBundledAncillary,
    ancillaryPriceEur,
    contractDate,
    d96X,
    d96Y,
  }
}

async function flushBatch(client, batch, snapshotId) {
  if (batch.length === 0) return
  const placeholders = []
  const params = []
  for (let i = 0; i < batch.length; i += 1) {
    const r = batch[i]
    const b = i * 16
    placeholders.push(
      `($${b + 1}, true, true, true, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, $${b + 6}, $${b + 7}, $${b + 8}, $${b + 9}, $${b + 10}, $${b + 11}, $${b + 12}, $${b + 13}::date, ST_SetSRID(ST_MakePoint($${b + 14}, $${b + 15}), 3794), $${b + 16}::uuid, now())`
    )
    params.push(
      r.externalTxId,
      r.propertyType,
      r.buildingType,
      r.statisticalDistrict,
      r.koId,
      r.yearBuilt,
      r.areaNetM2,
      r.areaUsableM2,
      r.priceEur,
      r.priceEurM2,
      r.hasBundledAncillary,
      r.ancillaryPriceEur,
      r.contractDate,
      r.d96X,
      r.d96Y,
      snapshotId
    )
  }

  await client.query(
    `INSERT INTO cadastre.etn_sales (
       external_tx_id, is_market, is_single_unit, is_non_related_party,
       property_type, building_type, statistical_district, ko_id, year_built,
       area_net_m2, area_usable_m2, price_eur, price_eur_m2,
       has_bundled_ancillary, ancillary_price_eur, contract_date, geom,
       snapshot_id, updated_at
     ) VALUES ${placeholders.join(",\n")}
     ON CONFLICT (external_tx_id) DO UPDATE SET
       property_type = EXCLUDED.property_type,
       building_type = EXCLUDED.building_type,
       statistical_district = EXCLUDED.statistical_district,
       ko_id = EXCLUDED.ko_id,
       area_net_m2 = EXCLUDED.area_net_m2,
       area_usable_m2 = EXCLUDED.area_usable_m2,
       price_eur = EXCLUDED.price_eur,
       price_eur_m2 = EXCLUDED.price_eur_m2,
       contract_date = EXCLUDED.contract_date,
       geom = EXCLUDED.geom,
       snapshot_id = EXCLUDED.snapshot_id,
       updated_at = now()`,
    params
  )
}

function listZipCsvEntries(zipPath) {
  return new Promise((resolve, reject) => {
    const proc = spawn("unzip", ["-Z1", zipPath], { stdio: ["ignore", "pipe", "pipe"] })
    let stdout = ""
    let stderr = ""
    proc.stdout.on("data", (d) => { stdout += d.toString("utf8") })
    proc.stderr.on("data", (d) => { stderr += d.toString("utf8") })
    proc.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`unzip -Z1 failed (${code}): ${stderr}`))
        return
      }
      const entries = stdout
        .split(/\r?\n/)
        .map((e) => e.trim())
        .filter((e) => e.toLowerCase().endsWith(".csv"))
      resolve(entries)
    })
  })
}

async function processReadableStream(stream, opts, stats, client) {
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity })
  let header = null
  let batch = []
  for await (const rawLine of rl) {
    const line = rawLine.trim()
    if (!line) continue
    if (!header) {
      header = resolveEtnHeaderIndices(line)
      continue
    }
    stats.totalRows += 1
    const parsed = parseEtnSaleRow(line, header, opts.cutoffIso)
    if (!parsed) {
      stats.skippedRows += 1
      continue
    }
    stats.validRows += 1
    if (opts.dryRun) {
      if (parsed.koId !== null) stats.koIds.add(parsed.koId)
      if (parsed.statisticalDistrict) {
        stats.municipalities.add(parsed.statisticalDistrict)
      }
      continue
    }
    batch.push(parsed)
    if (batch.length >= opts.batchSize) {
      await flushBatch(client, batch, opts.snapshotId)
      stats.batchesFlushed += 1
      batch = []
    }
  }
  if (!opts.dryRun && batch.length > 0) {
    await flushBatch(client, batch, opts.snapshotId)
    stats.batchesFlushed += 1
  }
}

export function classifyEtnCsvKind(filename) {
  const upper = String(filename ?? "").toUpperCase()
  if (upper.includes("_POSLI_")) return "posli"
  if (upper.includes("_DELISTAVB_")) return "delistavb"
  if (upper.includes("_ZEMLJISCA_")) return "zemljisca"
  return "flat"
}

export function resolvePosliHeaderIndices(headerLine) {
  const cleanHeader = headerLine.replace(/^\u{FEFF}/u, "")
  const sep = cleanHeader.includes(";") ? ";" : ","
  const headers = splitCsvLine(cleanHeader, sep).map((h) =>
    h.replaceAll(/^"|"$/g, "").trim().toLowerCase()
  )
  const idx = (names) =>
    headers.findIndex((h) => names.some((n) => h === n || h.includes(n)))

  return {
    sep,
    iId: idx(["id_posla", "external_tx_id", "tx_id"]),
    iMarket: idx(["trznost_posla", "trzna_vrednost", "is_market", "trznost"]),
    iRelated: idx(["nepovezani", "is_non_related_party", "povezane_osebe"]),
    iAmount: idx(["pogodbena_cena_odskodnina", "pogodbena_cena", "price_eur"]),
    iDate: idx(["datum_sklenitve_pogodbe", "datum_sklenitve", "contract_date"]),
    iAncillary: idx(["pridruzeni_deli", "has_bundled_ancillary"]),
    iAncPrice: idx(["cena_pridruzenih", "ancillary_price_eur"]),
  }
}

export function parsePosliRow(line, h, cutoffIso) {
  const cols = splitCsvLine(line, h.sep)
  const id = cols[h.iId === -1 ? 0 : h.iId] ?? ""
  const amountEur = h.iAmount !== -1 ? parseSlovenianNumber(cols[h.iAmount]) : null
  const contractDate = h.iDate !== -1 ? normalizeEtnDate(cols[h.iDate] ?? "") : null
  if (!id || amountEur === null || amountEur <= 0 || !contractDate) return null
  if (cutoffIso && contractDate < cutoffIso) return null

  const rawMarket = (h.iMarket !== -1 ? cols[h.iMarket] ?? "1" : "1").toLowerCase()
  const isMarket =
    h.iMarket === -1 || rawMarket === "1" || rawMarket === "true" || rawMarket === "da"
  const rawRelated = (h.iRelated !== -1 ? cols[h.iRelated] ?? "true" : "true").toLowerCase()
  const isNonRelatedParty =
    h.iRelated === -1 ||
    (rawRelated !== "false" && rawRelated !== "0" && rawRelated !== "povezana")
  if (!isMarket || !isNonRelatedParty) return null

  return {
    externalTxId: id,
    amountEur,
    contractDate,
    hasBundledAncillary:
      h.iAncillary !== -1 &&
      ["1", "true", "da"].includes((cols[h.iAncillary] ?? "").toLowerCase()),
    ancillaryPriceEur:
      h.iAncPrice !== -1 ? parseSlovenianNumber(cols[h.iAncPrice]) : null,
  }
}

export function joinKnpRecords(dealsMap, unitsMap) {
  const out = []
  for (const [id, deal] of dealsMap) {
    const unit = unitsMap.get(id)
    if (!unit || unit.count !== 1 || unit.d96X === null || unit.d96Y === null) {
      continue
    }
    const areaForUnitPrice = unit.areaUsableM2 ?? unit.areaNetM2
    const netAmount =
      deal.hasBundledAncillary && deal.ancillaryPriceEur
        ? Math.max(1, deal.amountEur - deal.ancillaryPriceEur)
        : deal.amountEur
    const priceEurM2 =
      areaForUnitPrice && areaForUnitPrice > 0
        ? Math.round((netAmount / areaForUnitPrice) * 100) / 100
        : null
    if (priceEurM2 === null || !Number.isFinite(priceEurM2) || priceEurM2 <= 0) {
      continue
    }
    out.push({
      externalTxId: id,
      propertyType: unit.propertyType,
      buildingType: unit.buildingType,
      statisticalDistrict: unit.statisticalDistrict,
      koId: unit.koId,
      yearBuilt: unit.yearBuilt,
      areaNetM2: unit.areaNetM2,
      areaUsableM2: unit.areaUsableM2,
      priceEur: deal.amountEur,
      priceEurM2,
      hasBundledAncillary: deal.hasBundledAncillary,
      ancillaryPriceEur: deal.ancillaryPriceEur,
      contractDate: deal.contractDate,
      d96X: unit.d96X,
      d96Y: unit.d96Y,
    })
  }
  return out
}

async function processPosliStream(stream, cutoffIso, dealsMap, stats) {
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity })
  let header = null
  for await (const rawLine of rl) {
    const line = rawLine.trim()
    if (!line) continue
    if (!header) {
      header = resolvePosliHeaderIndices(line)
      continue
    }
    stats.totalRows += 1
    const deal = parsePosliRow(line, header, cutoffIso)
    if (!deal) {
      stats.skippedRows += 1
      continue
    }
    dealsMap.set(deal.externalTxId, deal)
  }
}

async function processUnitStream(stream, defaultType, dealsMap, unitsMap) {
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity })
  let header = null
  for await (const rawLine of rl) {
    const line = rawLine.trim()
    if (!line) continue
    if (!header) {
      header = resolveEtnHeaderIndices(line)
      continue
    }
    const cols = splitCsvLine(line, header.sep)
    const id = cols[header.iId === -1 ? 0 : header.iId] ?? ""
    if (!id || !dealsMap.has(id)) continue
    const existing = unitsMap.get(id)
    if (existing) {
      existing.count += 1
      continue
    }
    unitsMap.set(id, {
      count: 1,
      propertyType:
        (header.iPropType !== -1 ? cols[header.iPropType] : "") || defaultType,
      buildingType:
        header.iBldType !== -1 ? cols[header.iBldType] || null : null,
      statisticalDistrict:
        header.iDistrict !== -1 ? cols[header.iDistrict] || null : null,
      koId: header.iKo !== -1 ? parseOptionalInt(cols[header.iKo]) : null,
      yearBuilt:
        header.iYear !== -1 ? parseOptionalInt(cols[header.iYear]) : null,
      areaNetM2:
        header.iNet !== -1 ? parseSlovenianNumber(cols[header.iNet]) : null,
      areaUsableM2:
        header.iUsable !== -1
          ? parseSlovenianNumber(cols[header.iUsable])
          : null,
      d96X: header.iX !== -1 ? parseSlovenianNumber(cols[header.iX]) : null,
      d96Y: header.iY !== -1 ? parseSlovenianNumber(cols[header.iY]) : null,
    })
  }
}

async function openZipCsvStream(zipPath, entry) {
  const proc = spawn("unzip", ["-p", zipPath, entry], {
    stdio: ["ignore", "pipe", "pipe"],
  })
  return {
    stream: proc.stdout,
    done: () =>
      new Promise((resolve, reject) => {
        proc.on("close", (code) => {
          if (code === 0) resolve()
          else reject(new Error(`unzip -p ${entry} exited with ${code}`))
        })
      }),
  }
}

async function processInputFile(filePath, opts, stats, client) {
  const lower = filePath.toLowerCase()
  if (lower.endsWith(".zip")) {
    const entries = await listZipCsvEntries(filePath)
    const posliEntries = entries.filter((e) => classifyEtnCsvKind(e) === "posli")
    const unitEntries = entries.filter((e) => {
      const k = classifyEtnCsvKind(e)
      return k === "delistavb" || k === "zemljisca"
    })
    if (posliEntries.length > 0 && unitEntries.length > 0) {
      const dealsMap = new Map()
      const unitsMap = new Map()
      for (const entry of posliEntries) {
        console.log(`[etn-ingest] Streaming KNP POSLI: ${path.basename(filePath)}!${entry}`)
        const { stream, done } = await openZipCsvStream(filePath, entry)
        await processPosliStream(stream, opts.cutoffIso, dealsMap, stats)
        await done()
      }
      for (const entry of unitEntries) {
        const defaultType =
          classifyEtnCsvKind(entry) === "zemljisca" ? "zemljisce" : "stanovanje"
        console.log(`[etn-ingest] Streaming KNP units: ${path.basename(filePath)}!${entry}`)
        const { stream, done } = await openZipCsvStream(filePath, entry)
        await processUnitStream(stream, defaultType, dealsMap, unitsMap)
        await done()
      }
      const joined = joinKnpRecords(dealsMap, unitsMap)
      stats.validRows += joined.length
      stats.skippedRows += Math.max(0, dealsMap.size - joined.length)
      if (opts.dryRun) {
        for (const r of joined) {
          if (r.koId !== null) stats.koIds.add(r.koId)
          if (r.statisticalDistrict) stats.municipalities.add(r.statisticalDistrict)
        }
        return
      }
      for (let i = 0; i < joined.length; i += opts.batchSize) {
        await flushBatch(client, joined.slice(i, i + opts.batchSize), opts.snapshotId)
        stats.batchesFlushed += 1
      }
      return
    }
    for (const entry of entries) {
      console.log(`[etn-ingest] Streaming ZIP entry: ${path.basename(filePath)}!${entry}`)
      const { stream, done } = await openZipCsvStream(filePath, entry)
      await processReadableStream(stream, opts, stats, client)
      await done()
    }
    return
  }
  console.log(`[etn-ingest] Streaming CSV file: ${filePath}`)
  await processReadableStream(
    fs.createReadStream(filePath, { encoding: "utf8" }),
    opts,
    stats,
    client
  )
}

function parseCliArgs(argv) {
  const args = {
    dryRun: false,
    file: null,
    dir: null,
    maxAgeMonths: 36,
    asOf: new Date().toISOString().slice(0, 10),
    batchSize: ETN_BATCH_SIZE,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    if (a === "--dry-run") args.dryRun = true
    else if (a === "--file") args.file = argv[++i] ?? null
    else if (a === "--dir") args.dir = argv[++i] ?? null
    else if (a === "--max-age-months") args.maxAgeMonths = Number(argv[++i] ?? 36)
    else if (a === "--as-of") args.asOf = argv[++i] ?? args.asOf
    else if (a === "--batch-size") args.batchSize = Math.max(1, Number(argv[++i] ?? ETN_BATCH_SIZE))
  }
  return args
}

async function downloadToTemp(url) {
  const res = await fetch(url, {
    headers: { "user-agent": "geopodatki.si/1.1 (+https://geopodatki.si)" },
    signal: AbortSignal.timeout(120_000),
  })
  if (!res.ok) {
    throw new Error(`Failed downloading ${url}: HTTP ${res.status}`)
  }
  const ext = url.toLowerCase().includes(".csv") ? ".csv" : ".zip"
  const tmpPath = path.join(os.tmpdir(), `gurs-etn-${Date.now()}${ext}`)
  const buf = Buffer.from(await res.arrayBuffer())
  fs.writeFileSync(tmpPath, buf)
  return tmpPath
}

async function main() {
  loadEnvIfNeeded()
  const args = parseCliArgs(process.argv.slice(2))
  const cutoffDate = new Date()
  cutoffDate.setMonth(cutoffDate.getMonth() - args.maxAgeMonths)
  const cutoffIso = cutoffDate.toISOString().slice(0, 10)
  const snapshotId = randomUUID()

  const files = []
  let tempFile = null
  if (args.file) {
    files.push(path.resolve(args.file))
  } else if (args.dir) {
    const dir = path.resolve(args.dir)
    for (const entry of fs.readdirSync(dir).sort()) {
      if (/\.(zip|csv)$/i.test(entry)) {
        files.push(path.join(dir, entry))
      }
    }
  } else if (process.env.GURS_ETN_ZIP_URL) {
    tempFile = await downloadToTemp(process.env.GURS_ETN_ZIP_URL)
    files.push(tempFile)
  } else {
    throw new Error("Provide --file <path.zip|csv>, --dir <dir>, or set GURS_ETN_ZIP_URL")
  }

  const stats = {
    totalRows: 0,
    validRows: 0,
    skippedRows: 0,
    batchesFlushed: 0,
    koIds: new Set(),
    municipalities: new Set(),
  }

  const geoUrl = process.env.DATABASE_URL_GEO
  if (!args.dryRun && !geoUrl) {
    throw new Error("DATABASE_URL_GEO is required for live ingest (or pass --dry-run)")
  }

  const pg = !args.dryRun
    ? createRequire(path.join(process.cwd(), "packages/db/package.json"))("pg")
    : null
  const geoClient = !args.dryRun ? new pg.Client({ connectionString: geoUrl }) : null
  if (geoClient) await geoClient.connect()

  try {
    for (const f of files) {
      await processInputFile(
        f,
        {
          dryRun: args.dryRun,
          cutoffIso,
          batchSize: args.batchSize,
          snapshotId,
        },
        stats,
        geoClient
      )
    }

    if (geoClient) {
      const countRes = await geoClient.query(
        `SELECT count(*)::int AS cnt FROM cadastre.etn_sales`
      )
      const actualRowCount = Number(countRes.rows[0]?.cnt ?? stats.validRows)
      await geoClient.query(
        `INSERT INTO cadastre.dataset_snapshot (
           dataset_key, source, as_of, cadence_days, row_count, snapshot_id, updated_at
         ) VALUES ('etn_sales', 'GURS ETN Prodaja (CC BY 4.0)', $1::date, 90, $2, $3::uuid, now())
         ON CONFLICT (dataset_key) DO UPDATE SET
           source = EXCLUDED.source,
           as_of = EXCLUDED.as_of,
           cadence_days = EXCLUDED.cadence_days,
           row_count = EXCLUDED.row_count,
           snapshot_id = EXCLUDED.snapshot_id,
           updated_at = now()`,
        [args.asOf, actualRowCount, snapshotId]
      )
      console.log(`[etn-ingest] Updated cadastre.dataset_snapshot etn_sales row_count=${actualRowCount}`)

      if (process.env.DATABASE_URL_APP) {
        const opsClient = new pg.Client({ connectionString: process.env.DATABASE_URL_APP })
        await opsClient.connect()
        try {
          await opsClient.query(
            `INSERT INTO core.cron_state (name, next_run_at, last_run_at)
             VALUES ('s51.etn_transactions_ingest', now() + interval '90 days', now())
             ON CONFLICT (name) DO UPDATE SET
               next_run_at = EXCLUDED.next_run_at,
               last_run_at = EXCLUDED.last_run_at`
          )
          console.log("[etn-ingest] Updated core.cron_state s51.etn_transactions_ingest")
        } finally {
          await opsClient.end()
        }
      }
    }

    console.log(
      JSON.stringify({
        mode: args.dryRun ? "dry-run" : "live",
        files: files.length,
        totalRows: stats.totalRows,
        validRows: stats.validRows,
        skippedRows: stats.skippedRows,
        batchesFlushed: stats.batchesFlushed,
        distinctKoIds: stats.koIds.size,
        distinctMunicipalities: stats.municipalities.size,
        asOf: args.asOf,
        cutoffIso,
      })
    )
  } finally {
    if (geoClient) await geoClient.end()
    if (tempFile && fs.existsSync(tempFile)) fs.unlinkSync(tempFile)
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((err) => {
    console.error("[etn-ingest] Fatal:", err instanceof Error ? err.message : err)
    process.exit(1)
  })
}
