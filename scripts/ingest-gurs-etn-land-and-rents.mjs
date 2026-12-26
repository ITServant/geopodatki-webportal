#!/usr/bin/env node
/**
 * Sprint J1: Parse GURS ETN ZEMLJISCA (land sales) & NP (rentals) ZIPs/CSVs
 * with strict TRZNOST_POSLA = 1 verification and explicit TRZNOST_POSLA = 5 lag counting.
 *
 * Usage:
 *   node scripts/ingest-gurs-etn-land-and-rents.mjs --mode land --dir /tmp/gurs-etn --dry-run
 *   node scripts/ingest-gurs-etn-land-and-rents.mjs --mode rents --dir /tmp/gurs-etn-rents --dry-run
 *   node scripts/ingest-gurs-etn-land-and-rents.mjs --mode both --sales-dir /tmp/gurs-etn --rents-dir /tmp/gurs-etn-rents --dry-run
 */
import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import fs from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import readline from "node:readline"
import { pathToFileURL } from "node:url"

import {
  normalizeEtnDate,
  parseOptionalInt,
  parseSlovenianNumber,
  splitCsvLine,
} from "./ingest-gurs-etn.mjs"

export const BATCH_SIZE = 1000

/**
 * Map official GURS sifranti VRSTA_ZEMLJISCA code (1..10) to canonical bucket.
 * 1-3: stavbno, 7-8: kmetijsko, 9: gozdno, 4/5/6/10: drugo.
 */
export function mapLandUseCategory(rawCode) {
  const code = parseOptionalInt(rawCode)
  if (code === 1 || code === 2 || code === 3) return "stavbno"
  if (code === 7 || code === 8) return "kmetijsko"
  if (code === 9) return "gozdno"
  return "drugo"
}

export function computeMedian(values) {
  if (!values || values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  const val =
    sorted.length % 2 === 0
      ? (sorted[mid - 1] + sorted[mid]) / 2
      : sorted[mid]
  return Math.round(val * 100) / 100
}

export function computePercentile(values, p) {
  if (!values || values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const idx = (sorted.length - 1) * p
  const lo = Math.floor(idx)
  const hi = Math.ceil(idx)
  if (lo === hi) return Math.round(sorted[lo] * 100) / 100
  const val = sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo)
  return Math.round(val * 100) / 100
}

export function computeGrossRentalYield(rentEurM2Month, saleEurM2) {
  if (
    !Number.isFinite(rentEurM2Month) ||
    !Number.isFinite(saleEurM2) ||
    rentEurM2Month <= 0 ||
    saleEurM2 <= 0
  ) {
    return null
  }
  const annualRent = rentEurM2Month * 12
  const grossYieldPct = Math.round((annualRent / saleEurM2) * 10000) / 100
  const paybackYears = Math.round((saleEurM2 / annualRent) * 10) / 10
  return { grossYieldPct, paybackYears }
}

function listZipCsvEntries(zipPath) {
  return new Promise((resolve, reject) => {
    const proc = spawn("unzip", ["-Z1", zipPath], { stdio: ["ignore", "pipe", "pipe"] })
    let stdout = ""
    let stderr = ""
    proc.stdout.on("data", (d) => { stdout += d.toString("utf8") })
    proc.stderr.on("data", (d) => { stderr += d.toString("utf8") })
    proc.on("close", (code) => {
      if (code !== 0) reject(new Error(`unzip -Z1 failed (${code}): ${stderr}`))
      else {
        resolve(
          stdout
            .split(/\r?\n/)
            .map((e) => e.trim())
            .filter((e) => e.toLowerCase().endsWith(".csv"))
        )
      }
    })
  })
}

function openZipCsvStream(zipPath, entry) {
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

function buildHeaderLookup(headerLine) {
  const clean = headerLine.replace(/^\uFEFF/, "")
  const sep = clean.includes(";") ? ";" : ","
  const headers = splitCsvLine(clean, sep).map((h) =>
    h.replaceAll(/^"|"$/g, "").trim().toLowerCase()
  )
  const idx = (names) => headers.findIndex((h) => names.some((n) => h === n || h.includes(n)))
  return { sep, headers, idx }
}

function parseLandZipStats(filePath, stats, cutoffIso) {
  return (async () => {
    const entries = await listZipCsvEntries(filePath)
    const posliEntry = entries.find((e) => e.toUpperCase().includes("_POSLI_"))
    const landEntry = entries.find((e) => e.toUpperCase().includes("_ZEMLJISCA_"))
    if (!posliEntry || !landEntry) return []

    const deals = new Map()
    {
      const { stream, done } = openZipCsvStream(filePath, posliEntry)
      const rl = readline.createInterface({ input: stream, crlfDelay: Infinity })
      let h = null
      for await (const raw of rl) {
        const line = raw.trim()
        if (!line) continue
        if (!h) {
          const base = buildHeaderLookup(line)
          h = {
            sep: base.sep,
            iId: base.idx(["id_posla"]),
            iPrice: base.idx(["pogodbena_cena_odskodnina", "pogodbena_cena"]),
            iDate: base.idx(["datum_sklenitve_pogodbe", "datum_sklenitve"]),
            iTrznost: base.idx(["trznost_posla"]),
          }
          continue
        }
        stats.posliRows += 1
        const cols = splitCsvLine(line, h.sep)
        const id = cols[h.iId] ?? ""
        const trznost = (cols[h.iTrznost] ?? "").trim()
        if (trznost === "5") {
          stats.unverifiedLagCount += 1
          continue
        }
        if (trznost !== "1") continue
        const price = parseSlovenianNumber(cols[h.iPrice])
        const contractDate = normalizeEtnDate(cols[h.iDate] ?? "")
        if (!id || !price || price <= 0 || !contractDate) continue
        if (cutoffIso && contractDate < cutoffIso) continue
        deals.set(id, { priceEur: price, contractDate })
      }
      await done()
    }

    const landByDeal = new Map()
    {
      const { stream, done } = openZipCsvStream(filePath, landEntry)
      const rl = readline.createInterface({ input: stream, crlfDelay: Infinity })
      let h = null
      for await (const raw of rl) {
        const line = raw.trim()
        if (!line) continue
        if (!h) {
          const base = buildHeaderLookup(line)
          h = {
            sep: base.sep,
            iId: base.idx(["id_posla"]),
            iKo: base.idx(["sifra_ko"]),
            iKoName: base.idx(["ime_ko"]),
            iMuni: base.idx(["obcina"]),
            iParcel: base.idx(["parcelna_stevilka"]),
            iKind: base.idx(["vrsta_zemljisca"]),
            iArea: base.idx(["povrsina_parcele"]),
            iX: base.idx(["e_centroid"]),
            iY: base.idx(["n_centroid"]),
          }
          continue
        }
        const cols = splitCsvLine(line, h.sep)
        const id = cols[h.iId] ?? ""
        if (!id || !deals.has(id)) continue
        const list = landByDeal.get(id) ?? []
        list.push({
          koId: parseOptionalInt(cols[h.iKo]),
          koName: cols[h.iKoName] || null,
          municipality: cols[h.iMuni] || null,
          parcelNumber: cols[h.iParcel] || "",
          landUseCode: parseOptionalInt(cols[h.iKind]),
          landUseCategory: mapLandUseCategory(cols[h.iKind]),
          areaM2: parseSlovenianNumber(cols[h.iArea]),
          d96X: parseSlovenianNumber(cols[h.iX]),
          d96Y: parseSlovenianNumber(cols[h.iY]),
        })
        landByDeal.set(id, list)
      }
      await done()
    }

    const rows = []
    for (const [id, deal] of deals) {
      const parcels = landByDeal.get(id)
      // Single-parcel land deals only for clean €/m² benchmarks
      if (!parcels || parcels.length !== 1) continue
      const p = parcels[0]
      if (!p.areaM2 || p.areaM2 <= 0 || p.d96X === null || p.d96Y === null) continue
      const priceEurM2 = Math.round((deal.priceEur / p.areaM2) * 100) / 100
      if (!Number.isFinite(priceEurM2) || priceEurM2 <= 0 || priceEurM2 > 20000) continue
      rows.push({
        externalTxId: id,
        parcelNumber: p.parcelNumber || "1",
        landUseCode: p.landUseCode,
        landUseCategory: p.landUseCategory,
        statisticalDistrict: p.municipality,
        koId: p.koId,
        koName: p.koName,
        areaM2: p.areaM2,
        priceEur: deal.priceEur,
        priceEurM2,
        contractDate: deal.contractDate,
        d96X: p.d96X,
        d96Y: p.d96Y,
      })
    }
    return rows
  })()
}

function mapRentPropertyType(rawCode) {
  const code = (rawCode ?? "").trim()
  if (code === "1") return "hisa"
  if (code === "2") return "stanovanje"
  return null
}

async function parseRentZip(filePath, stats, cutoffIso) {
  const entries = await listZipCsvEntries(filePath)
  const posliEntry = entries.find((e) => e.toUpperCase().includes("_POSLI_"))
  const unitsEntry = entries.find((e) => e.toUpperCase().includes("_DELISTAVB_"))
  if (!posliEntry || !unitsEntry) return []

  const deals = new Map()
  {
    const { stream, done } = openZipCsvStream(filePath, posliEntry)
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity })
    let h = null
    for await (const raw of rl) {
      const line = raw.trim()
      if (!line) continue
      if (!h) {
        const base = buildHeaderLookup(line)
        h = {
          sep: base.sep,
          iId: base.idx(["id_posla"]),
          iRentType: base.idx(["vrsta_najemnega_posla"]),
          iAkta: base.idx(["vrsta_akta"]),
          iRent: base.idx(["pogodbena_najemnina", "mesecna_najemnina", "najemnina"]),
          iDate: base.idx(["datum_sklenitve_pogodbe", "datum_sklenitve"]),
          iTrznost: base.idx(["trznost_posla"]),
        }
        continue
      }
      stats.posliRows += 1
      const cols = splitCsvLine(line, h.sep)
      const id = cols[h.iId] ?? ""
      const trznost = (cols[h.iTrznost] ?? "").trim()
      if (trznost === "5") {
        stats.unverifiedLagCount += 1
        continue
      }
      // GURS marks commercial/parking leases as trz=1 and verified residential
      // leases as trz=4 ("Neopredeljen posel"). Exclude trz=2 (invalid), trz=3 (other), trz=5 (lag).
      if (trznost !== "1" && trznost !== "4") continue
      // Strictly free-market leases: sifrant 25, VRSTA_NAJEMNEGA_POSLA = 1
      // ("Oddajanje stavb ali njihovih delov na prostem trgu")
      if (h.iRentType >= 0) {
        const rentType = (cols[h.iRentType] ?? "").trim()
        if (rentType !== "1") {
          stats.nonFreeMarketSkipped = (stats.nonFreeMarketSkipped ?? 0) + 1
          continue
        }
      }
      // Base contracts only (sifrant 83, VRSTA_AKTA = 1), excluding annexes
      if (h.iAkta >= 0) {
        const akta = (cols[h.iAkta] ?? "").trim()
        if (akta && akta !== "1") continue
      }
      const rent = parseSlovenianNumber(cols[h.iRent])
      const contractDate = normalizeEtnDate(cols[h.iDate] ?? "")
      if (!id || !rent || rent <= 0 || !contractDate) continue
      if (cutoffIso && contractDate < cutoffIso) continue
      deals.set(id, { rentEurMonth: rent, contractDate })
    }
    await done()
  }

  const units = new Map()
  {
    const { stream, done } = openZipCsvStream(filePath, unitsEntry)
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity })
    let h = null
    for await (const raw of rl) {
      const line = raw.trim()
      if (!line) continue
      if (!h) {
        const base = buildHeaderLookup(line)
        h = {
          sep: base.sep,
          iId: base.idx(["id_posla"]),
          iKo: base.idx(["sifra_ko"]),
          iMuni: base.idx(["obcina"]),
          iPropType: base.idx(["vrsta_oddanih_prostorov", "vrsta_dela_stavbe"]),
          iRentedArea: base.idx(["povrsina_oddanih_prostorov"]),
          iRentedUsable: base.idx(["uporabna_povrsina_oddanih_prostorov"]),
          iNet: base.idx(["povrsina_dela_stavbe"]),
          iUsable: base.idx(["uporabna_povrsina_dela_stavbe", "uporabna_povrsina"]),
          iYear: base.idx(["leto_izgradnje"]),
          iX: base.idx(["e_centroid"]),
          iY: base.idx(["n_centroid"]),
        }
        continue
      }
      const cols = splitCsvLine(line, h.sep)
      const id = cols[h.iId] ?? ""
      if (!id || !deals.has(id)) continue
      const existing = units.get(id)
      if (existing) {
        existing.count += 1
        continue
      }
      const propertyType = mapRentPropertyType(h.iPropType >= 0 ? cols[h.iPropType] : "")
      if (!propertyType) {
        stats.nonResidentialSkipped = (stats.nonResidentialSkipped ?? 0) + 1
        units.set(id, { count: 99, propertyType: null })
        continue
      }
      const areaUsable =
        (h.iRentedUsable >= 0 ? parseSlovenianNumber(cols[h.iRentedUsable]) : null) ??
        (h.iUsable >= 0 ? parseSlovenianNumber(cols[h.iUsable]) : null)
      const areaNet =
        (h.iRentedArea >= 0 ? parseSlovenianNumber(cols[h.iRentedArea]) : null) ??
        (h.iNet >= 0 ? parseSlovenianNumber(cols[h.iNet]) : null)
      units.set(id, {
        count: 1,
        koId: parseOptionalInt(cols[h.iKo]),
        municipality: cols[h.iMuni] || null,
        propertyType,
        areaNetM2: areaNet,
        areaUsableM2: areaUsable,
        yearBuilt: parseOptionalInt(cols[h.iYear]),
        d96X: parseSlovenianNumber(cols[h.iX]),
        d96Y: parseSlovenianNumber(cols[h.iY]),
      })
    }
    await done()
  }

  const out = []
  for (const [id, deal] of deals) {
    const u = units.get(id)
    if (!u || u.count !== 1 || !u.propertyType || u.d96X === null || u.d96Y === null) continue
    const area = u.areaUsableM2 && u.areaUsableM2 > 0 ? u.areaUsableM2 : u.areaNetM2
    if (!area || area <= 0) continue
    const rentEurM2 = Math.round((deal.rentEurMonth / area) * 100) / 100
    if (!Number.isFinite(rentEurM2) || rentEurM2 < 1 || rentEurM2 > 80) continue
    out.push({
      externalTxId: id,
      propertyType: u.propertyType,
      statisticalDistrict: u.municipality,
      koId: u.koId,
      yearBuilt: u.yearBuilt,
      areaNetM2: u.areaNetM2,
      areaUsableM2: u.areaUsableM2,
      rentEurMonth: deal.rentEurMonth,
      rentEurM2Month: rentEurM2,
      contractDate: deal.contractDate,
      d96X: u.d96X,
      d96Y: u.d96Y,
    })
  }
  return out
}

function summarizeDryRun(rows, categoryField, valueField) {
  const byCat = new Map()
  const munis = new Set()
  const byMuni = new Map()
  for (const r of rows) {
    const cat = r[categoryField] ?? "unknown"
    if (!byCat.has(cat)) byCat.set(cat, [])
    byCat.get(cat).push(r[valueField])
    if (r.statisticalDistrict) {
      munis.add(r.statisticalDistrict)
      const k = r.statisticalDistrict
      if (!byMuni.has(k)) byMuni.set(k, [])
      byMuni.get(k).push(r[valueField])
    }
  }
  const categories = {}
  for (const [cat, vals] of byCat) {
    categories[cat] = {
      count: vals.length,
      median: computeMedian(vals),
      p25: computePercentile(vals, 0.25),
      p75: computePercentile(vals, 0.75),
    }
  }
  const topMunis = [...byMuni.entries()]
    .filter(([, vals]) => vals.length >= 5)
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 5)
    .map(([muni, vals]) => ({
      municipality: muni,
      n: vals.length,
      median: computeMedian(vals),
    }))
  return {
    totalValidRows: rows.length,
    distinctMunicipalities: munis.size,
    categories,
    topMunicipalities: topMunis,
  }
}

function parseArgs(argv) {
  const args = {
    mode: "both",
    salesDir: "/tmp/gurs-etn",
    rentsDir: "/tmp/gurs-etn-rents",
    dryRun: false,
    maxAgeMonths: 60,
    asOf: new Date().toISOString().slice(0, 10),
  }
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    if (a === "--mode") args.mode = argv[++i] ?? "both"
    else if (a === "--sales-dir" || a === "--dir") args.salesDir = argv[++i] ?? args.salesDir
    else if (a === "--rents-dir") args.rentsDir = argv[++i] ?? args.rentsDir
    else if (a === "--dry-run") args.dryRun = true
    else if (a === "--max-age-months") args.maxAgeMonths = Number(argv[++i] ?? 60)
    else if (a === "--as-of") args.asOf = argv[++i] ?? args.asOf
  }
  return args
}

async function upsertLandSalesBatch(client, batch, snapshotId) {
  if (batch.length === 0) return
  const colsPerRow = 14
  const placeholders = []
  const values = []
  for (let i = 0; i < batch.length; i += 1) {
    const r = batch[i]
    const b = i * colsPerRow
    placeholders.push(
      `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, true, true, true, $${b + 5}, $${b + 6}, $${b + 7}, $${b + 8}, $${b + 9}, $${b + 10}, $${b + 11}::date, ST_SetSRID(ST_MakePoint($${b + 12}, $${b + 13}), 3794), $${b + 14}::uuid, now())`
    )
    values.push(
      r.externalTxId,
      r.parcelNumber,
      r.landUseCode,
      r.landUseCategory,
      r.statisticalDistrict,
      r.koId,
      r.koName,
      r.areaM2,
      r.priceEur,
      r.priceEurM2,
      r.contractDate,
      r.d96X,
      r.d96Y,
      snapshotId
    )
  }
  await client.query(
    `INSERT INTO cadastre.etn_land_sales (
       external_tx_id, parcel_number, land_use_code, land_use_category,
       is_market, is_single_unit, is_non_related_party,
       statistical_district, ko_id, ko_name, area_m2, price_eur, price_eur_m2,
       contract_date, geom, snapshot_id, updated_at
     ) VALUES ${placeholders.join(", ")}
     ON CONFLICT (external_tx_id, parcel_number) DO UPDATE SET
       land_use_code = EXCLUDED.land_use_code,
       land_use_category = EXCLUDED.land_use_category,
       statistical_district = EXCLUDED.statistical_district,
       ko_id = EXCLUDED.ko_id,
       ko_name = EXCLUDED.ko_name,
       area_m2 = EXCLUDED.area_m2,
       price_eur = EXCLUDED.price_eur,
       price_eur_m2 = EXCLUDED.price_eur_m2,
       contract_date = EXCLUDED.contract_date,
       geom = EXCLUDED.geom,
       snapshot_id = EXCLUDED.snapshot_id,
       updated_at = now()`,
    values
  )
}

async function upsertRentalsBatch(client, batch, snapshotId) {
  if (batch.length === 0) return
  const colsPerRow = 13
  const placeholders = []
  const values = []
  for (let i = 0; i < batch.length; i += 1) {
    const r = batch[i]
    const b = i * colsPerRow
    placeholders.push(
      `($${b + 1}, true, true, true, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, $${b + 6}, $${b + 7}, $${b + 8}, $${b + 9}, false, $${b + 10}::date, ST_SetSRID(ST_MakePoint($${b + 11}, $${b + 12}), 3794), $${b + 13}::uuid, now())`
    )
    values.push(
      r.externalTxId,
      r.propertyType,
      r.statisticalDistrict,
      r.koId,
      r.yearBuilt,
      r.areaNetM2,
      r.areaUsableM2,
      r.rentEurMonth,
      r.rentEurM2Month,
      r.contractDate,
      r.d96X,
      r.d96Y,
      snapshotId
    )
  }
  await client.query(
    `INSERT INTO cadastre.etn_rentals (
       external_tx_id, is_market, is_single_unit, is_non_related_party,
       property_type, statistical_district, ko_id, year_built,
       area_net_m2, area_usable_m2, rent_eur_month, rent_eur_m2_month,
       has_bundled_ancillary, contract_date, geom, snapshot_id, updated_at
     ) VALUES ${placeholders.join(", ")}
     ON CONFLICT (external_tx_id) DO UPDATE SET
       property_type = EXCLUDED.property_type,
       statistical_district = EXCLUDED.statistical_district,
       ko_id = EXCLUDED.ko_id,
       year_built = EXCLUDED.year_built,
       area_net_m2 = EXCLUDED.area_net_m2,
       area_usable_m2 = EXCLUDED.area_usable_m2,
       rent_eur_month = EXCLUDED.rent_eur_month,
       rent_eur_m2_month = EXCLUDED.rent_eur_m2_month,
       contract_date = EXCLUDED.contract_date,
       geom = EXCLUDED.geom,
       snapshot_id = EXCLUDED.snapshot_id,
       updated_at = now()`,
    values
  )
}

export async function upsertMarketMedians(client, asOf, unverifiedLagCount) {
  const boundsRes = await client.query(`
    SELECT
      (SELECT max(contract_date)::text FROM cadastre.etn_sales) AS sales_max_date,
      (SELECT max(contract_date)::text FROM cadastre.etn_rentals) AS rents_max_date
  `)
  const salesMaxDate = boundsRes.rows[0]?.sales_max_date ?? asOf
  const rentsMaxDate = boundsRes.rows[0]?.rents_max_date ?? asOf

  const res = await client.query(
    `WITH sales_agg AS (
       SELECT
         upper(trim(statistical_district)) AS muni,
         CASE trim(property_type)
           WHEN '1' THEN 'hisa'
           WHEN '2' THEN 'stanovanje'
           ELSE lower(trim(property_type))
         END AS property_type,
         count(*)::int AS sale_n,
         round(percentile_cont(0.5) WITHIN GROUP (ORDER BY price_eur_m2)::numeric, 2) AS sale_median,
         round(percentile_cont(0.25) WITHIN GROUP (ORDER BY price_eur_m2)::numeric, 2) AS sale_p25,
         round(percentile_cont(0.75) WITHIN GROUP (ORDER BY price_eur_m2)::numeric, 2) AS sale_p75
       FROM cadastre.etn_sales
       WHERE statistical_district IS NOT NULL
         AND trim(statistical_district) <> ''
         AND contract_date >= ($3::date - INTERVAL '24 months')
         AND price_eur_m2 > 0
       GROUP BY 1, 2
       HAVING count(*) >= 5
     ),
     rents_agg AS (
       SELECT
         upper(trim(statistical_district)) AS muni,
         lower(trim(property_type)) AS property_type,
         count(*)::int AS rent_n,
         round(percentile_cont(0.5) WITHIN GROUP (ORDER BY rent_eur_m2_month)::numeric, 2) AS rent_median
       FROM cadastre.etn_rentals
       WHERE statistical_district IS NOT NULL
         AND trim(statistical_district) <> ''
         AND contract_date >= ($4::date - INTERVAL '24 months')
         AND rent_eur_m2_month > 0
       GROUP BY 1, 2
       HAVING count(*) >= 5
     )
     INSERT INTO cadastre.etn_market_medians (
       municipality_code, ko_id, property_type, period_label,
       sample_count, median_eur_m2, p25_eur_m2, p75_eur_m2,
       rent_median_eur_m2_month, rent_sample_count,
       gross_yield_pct, payback_years, unverified_lag_count,
       as_of, source_license, source_attribution, updated_at
     )
     SELECT
       s.muni,
       0,
       s.property_type,
       '24m',
       s.sale_n,
       s.sale_median,
       s.sale_p25,
       s.sale_p75,
       r.rent_median,
       COALESCE(r.rent_n, 0),
       CASE
         WHEN r.rent_n >= 5 AND s.sale_n >= 5 AND s.sale_median > 0
           THEN round(((r.rent_median * 12) / s.sale_median * 100)::numeric, 2)
         ELSE NULL
       END,
       CASE
         WHEN r.rent_n >= 5 AND s.sale_n >= 5 AND r.rent_median > 0
           THEN round((s.sale_median / (r.rent_median * 12))::numeric, 1)
         ELSE NULL
       END,
       $2::int,
       $1::date,
       'GURS — Splošni pogoji',
       'GURS — Splošni pogoji',
       now()
     FROM sales_agg s
     LEFT JOIN rents_agg r
       ON r.muni = s.muni AND r.property_type = s.property_type
     ON CONFLICT (municipality_code, ko_id, property_type, period_label) DO UPDATE SET
       sample_count = EXCLUDED.sample_count,
       median_eur_m2 = EXCLUDED.median_eur_m2,
       p25_eur_m2 = EXCLUDED.p25_eur_m2,
       p75_eur_m2 = EXCLUDED.p75_eur_m2,
       rent_median_eur_m2_month = EXCLUDED.rent_median_eur_m2_month,
       rent_sample_count = EXCLUDED.rent_sample_count,
       gross_yield_pct = EXCLUDED.gross_yield_pct,
       payback_years = EXCLUDED.payback_years,
       unverified_lag_count = EXCLUDED.unverified_lag_count,
       as_of = EXCLUDED.as_of,
       source_license = EXCLUDED.source_license,
       source_attribution = EXCLUDED.source_attribution,
       updated_at = now()`,
    [asOf, unverifiedLagCount, salesMaxDate, rentsMaxDate]
  )
  return {
    rowsUpserted: res.rowCount ?? 0,
    salesMaxDate,
    rentsMaxDate,
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const cutoffDate = new Date(`${args.asOf}T00:00:00Z`)
  cutoffDate.setUTCMonth(cutoffDate.getUTCMonth() - args.maxAgeMonths)
  const cutoffIso = cutoffDate.toISOString().slice(0, 10)
  const output = { mode: args.dryRun ? "dry-run" : "live", asOf: args.asOf, cutoffIso }

  let allLand = []
  let allRents = []
  let totalLagCount = 0

  if (args.mode === "land" || args.mode === "both") {
    const stats = { posliRows: 0, unverifiedLagCount: 0 }
    if (fs.existsSync(args.salesDir)) {
      for (const f of fs.readdirSync(args.salesDir).sort()) {
        if (f.toLowerCase().endsWith(".zip")) {
          const rows = await parseLandZipStats(path.join(args.salesDir, f), stats, cutoffIso)
          allLand.push(...rows)
        }
      }
    }
    totalLagCount += stats.unverifiedLagCount
    output.land = {
      filesDir: args.salesDir,
      posliRowsScanned: stats.posliRows,
      unverifiedLagCount: stats.unverifiedLagCount,
      ...summarizeDryRun(allLand, "landUseCategory", "priceEurM2"),
    }
  }

  if (args.mode === "rents" || args.mode === "both") {
    const stats = {
      posliRows: 0,
      unverifiedLagCount: 0,
      nonFreeMarketSkipped: 0,
      nonResidentialSkipped: 0,
    }
    if (fs.existsSync(args.rentsDir)) {
      for (const f of fs.readdirSync(args.rentsDir).sort()) {
        if (f.toLowerCase().endsWith(".zip")) {
          const rows = await parseRentZip(path.join(args.rentsDir, f), stats, cutoffIso)
          allRents.push(...rows)
        }
      }
    }
    totalLagCount += stats.unverifiedLagCount
    output.rents = {
      filesDir: args.rentsDir,
      dirExists: fs.existsSync(args.rentsDir),
      posliRowsScanned: stats.posliRows,
      unverifiedLagCount: stats.unverifiedLagCount,
      nonFreeMarketSkipped: stats.nonFreeMarketSkipped,
      nonResidentialSkipped: stats.nonResidentialSkipped,
      ...summarizeDryRun(allRents, "propertyType", "rentEurM2Month"),
    }
  }

  if (!args.dryRun && process.env.DATABASE_URL_GEO) {
    const pg = createRequire(path.join(process.cwd(), "packages/db/package.json"))("pg")
    const client = new pg.Client({ connectionString: process.env.DATABASE_URL_GEO })
    await client.connect()
    try {
      const snapshotId = randomUUID()
      output.snapshotId = snapshotId
      await client.query("BEGIN")
      try {
        for (let i = 0; i < allLand.length; i += BATCH_SIZE) {
          await upsertLandSalesBatch(client, allLand.slice(i, i + BATCH_SIZE), snapshotId)
        }
        for (let i = 0; i < allRents.length; i += BATCH_SIZE) {
          await upsertRentalsBatch(client, allRents.slice(i, i + BATCH_SIZE), snapshotId)
        }

        const mediansUpserted = await upsertMarketMedians(client, args.asOf, totalLagCount)

        const landCountRes = await client.query(`SELECT count(*)::int AS cnt FROM cadastre.etn_land_sales`)
        const rentCountRes = await client.query(`SELECT count(*)::int AS cnt FROM cadastre.etn_rentals`)
        const landCount = Number(landCountRes.rows[0]?.cnt ?? 0)
        const rentCount = Number(rentCountRes.rows[0]?.cnt ?? 0)

        if (args.mode === "land" || args.mode === "both") {
          await client.query(
            `INSERT INTO cadastre.dataset_snapshot (
               dataset_key, source, as_of, cadence_days, row_count, snapshot_id, updated_at
             ) VALUES ('etn_land_sales', 'GURS ETN Zemljišča (GURS — Splošni pogoji)', $1::date, 90, $2, $3::uuid, now())
             ON CONFLICT (dataset_key) DO UPDATE SET
               source = EXCLUDED.source,
               as_of = EXCLUDED.as_of,
               cadence_days = EXCLUDED.cadence_days,
               row_count = EXCLUDED.row_count,
               snapshot_id = EXCLUDED.snapshot_id,
               updated_at = now()`,
            [args.asOf, landCount, snapshotId]
          )
        }
        if (args.mode === "rents" || args.mode === "both") {
          await client.query(
            `INSERT INTO cadastre.dataset_snapshot (
               dataset_key, source, as_of, cadence_days, row_count, snapshot_id, updated_at
             ) VALUES ('etn_rentals', 'GURS ETN Najem (GURS — Splošni pogoji)', $1::date, 90, $2, $3::uuid, now())
             ON CONFLICT (dataset_key) DO UPDATE SET
               source = EXCLUDED.source,
               as_of = EXCLUDED.as_of,
               cadence_days = EXCLUDED.cadence_days,
               row_count = EXCLUDED.row_count,
               snapshot_id = EXCLUDED.snapshot_id,
               updated_at = now()`,
            [args.asOf, rentCount, snapshotId]
          )
        }

        await client.query("COMMIT")
        output.dbWritten = {
          landRowsUpserted: allLand.length,
          landTotalRows: landCount,
          rentRowsUpserted: allRents.length,
          rentTotalRows: rentCount,
          mediansUpserted,
        }
      } catch (err) {
        await client.query("ROLLBACK")
        throw err
      }
    } finally {
      await client.end()
    }
  }

  console.log(JSON.stringify(output, null, 2))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((err) => {
    console.error("[etn-land-rents] Fatal:", err instanceof Error ? err.message : err)
    process.exit(1)
  })
}
