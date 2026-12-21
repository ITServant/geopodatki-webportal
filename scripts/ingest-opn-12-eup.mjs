import fs from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"

import pg from "pg"

import {
  MNVP_WFS_BASE_URL,
  OPN_12_MESTNE_OBCINE,
} from "./lib/opn-12-catalog.mjs"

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

export async function fetchMnvpNrpEupHits(bbox3794, options = {}) {
  const fetchFn = options.fetchFn ?? fetch
  const bboxParam = `${bbox3794.join(",")},EPSG:3794`
  const url =
    `${MNVP_WFS_BASE_URL}` +
    `?service=WFS&version=2.0.0&request=GetFeature` +
    `&typeNames=${encodeURIComponent("SI.MNVP.PA:NRP_OPN")}` +
    `&resultType=hits` +
    `&bbox=${encodeURIComponent(bboxParam)}`

  const res = await fetchFn(url, { signal: AbortSignal.timeout(20_000) })
  if (!res.ok) {
    throw new Error(`MNVP WFS hits returned HTTP ${String(res.status)}`)
  }
  const xml = await res.text()
  const match = xml.match(/numberMatched="(\d+)"/)
  if (!match) {
    throw new Error("MNVP WFS hits response missing numberMatched attribute")
  }
  return Number(match[1])
}

/**
 * Fetches all EUP+NRP polygons from MNVP PIS WFS 2.0.0 (`SI.MNVP.PA:NRP_OPN`)
 * for a given EPSG:3794 bounding box in pages.
 * Queries `resultType=hits` first and asserts `ingested === numberMatched` or throws.
 */
export async function fetchMnvpNrpEupFeatures(bbox3794, options = {}) {
  const fetchFn = options.fetchFn ?? fetch
  const pageSize = options.pageSize ?? 500
  const sortBy = options.sortBy ?? "EUP_OZN,NRP_OZN"
  const bboxParam = `${bbox3794.join(",")},EPSG:3794`

  const numberMatched = await fetchMnvpNrpEupHits(bbox3794, { fetchFn })
  if (numberMatched === 0) {
    return { numberMatched: 0, features: [] }
  }

  const allFeatures = []
  let startIndex = 0
  while (allFeatures.length < numberMatched) {
    const url =
      `${MNVP_WFS_BASE_URL}` +
      `?service=WFS&version=2.0.0&request=GetFeature` +
      `&typeNames=${encodeURIComponent("SI.MNVP.PA:NRP_OPN")}` +
      `&outputFormat=application/json` +
      `&bbox=${encodeURIComponent(bboxParam)}` +
      `&sortBy=${encodeURIComponent(sortBy)}` +
      `&count=${String(pageSize)}&startIndex=${String(startIndex)}`

    const res = await fetchFn(url, { signal: AbortSignal.timeout(30_000) })
    if (!res.ok) {
      throw new Error(`MNVP WFS returned HTTP ${String(res.status)}`)
    }
    const json = await res.json()
    const features = Array.isArray(json?.features) ? json.features : []
    if (features.length === 0) {
      break
    }
    allFeatures.push(...features)
    startIndex += features.length
  }

  if (allFeatures.length !== numberMatched) {
    throw new Error(
      `MNVP WFS count mismatch: ingested ${String(allFeatures.length)} != numberMatched ${String(numberMatched)}`
    )
  }

  return { numberMatched, features: allFeatures }
}

export async function upsertCityEupZones(
  client,
  city,
  features,
  tableName = "cadastre.opn_eup_zones_stg"
) {
  let upserted = 0
  for (const feat of features) {
    if (!feat?.geometry) continue
    const props = feat.properties ?? {}
    const eupCode = String(props.EUP_OZN ?? "").trim() || "SPLOŠNO"
    const nrpCode = String(props.NRP_OZN ?? "").trim() || "UNDEF"
    const nrpDetail = props.NRP_OPIS ? String(props.NRP_OPIS).trim() : null
    const eupName = props.NAZIV_PA ? String(props.NAZIV_PA).trim() : null
    const effectiveFrom =
      typeof props.DATUM_VEL === "string" ? props.DATUM_VEL.slice(0, 10) : null
    const geoJson = JSON.stringify(feat.geometry)

    await client.query(
      `INSERT INTO ${tableName} (
         municipality_code, municipality_name, is_city_municipality,
         eup_code, eup_name, nrp_code, nrp_detail,
         opn_act_ref, uradni_list_ref, source_url, effective_from, geom, updated_at
       )
       VALUES (
         $1, $2, true,
         $3, $4, $5, $6,
         $7, $8, $9, $10::date,
         ST_Multi(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON($11), 3794))),
         now()
       )
       ON CONFLICT (municipality_code, eup_code, nrp_code) DO UPDATE SET
         municipality_name = EXCLUDED.municipality_name,
         is_city_municipality = true,
         eup_name = COALESCE(EXCLUDED.eup_name, ${tableName}.eup_name),
         nrp_detail = COALESCE(EXCLUDED.nrp_detail, ${tableName}.nrp_detail),
         opn_act_ref = EXCLUDED.opn_act_ref,
         uradni_list_ref = EXCLUDED.uradni_list_ref,
         source_url = EXCLUDED.source_url,
         effective_from = COALESCE(EXCLUDED.effective_from, ${tableName}.effective_from),
         geom = ST_Multi(ST_MakeValid(ST_Union(${tableName}.geom, EXCLUDED.geom))),
         updated_at = now()`,
      [
        city.code,
        city.name,
        eupCode,
        eupName,
        nrpCode,
        nrpDetail,
        city.opnActRef,
        city.uradniListRef,
        city.sourceUrl,
        effectiveFrom,
        geoJson,
      ]
    )
    upserted += 1
  }

  return upserted
}

async function main() {
  loadEnvIfNeeded()
  const geoUrl = process.env.DATABASE_URL_GEO?.trim()
  if (!geoUrl) {
    throw new Error("DATABASE_URL_GEO is required for EUP ingestion.")
  }

  const pool = new pg.Pool({ connectionString: geoUrl })
  const client = await pool.connect()
  try {
    await client.query("TRUNCATE TABLE cadastre.opn_eup_zones_stg")

    let totalIngested = 0
    for (const city of OPN_12_MESTNE_OBCINE) {
      const { numberMatched, features } = await fetchMnvpNrpEupFeatures(
        city.bbox3794
      )
      const count = await upsertCityEupZones(
        client,
        city,
        features,
        "cadastre.opn_eup_zones_stg"
      )
      if (count !== features.filter((f) => Boolean(f?.geometry)).length) {
        throw new Error(
          `Staging insert mismatch for ${city.shortName}: ${String(count)} vs ${String(numberMatched)}`
        )
      }
      totalIngested += count
      console.log(
        JSON.stringify({
          city: city.shortName,
          code: city.code,
          numberMatched,
          fetched: features.length,
          staged: count,
        })
      )
    }

    const validRes = await client.query(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE geom IS NULL OR NOT ST_IsValid(geom))::int AS invalid_count
       FROM cadastre.opn_eup_zones_stg`
    )
    const { total, invalid_count: invalidCount } = validRes.rows[0]
    if (total === 0 || invalidCount > 0) {
      throw new Error(
        `Staging validation failed: total=${String(total)}, invalid=${String(invalidCount)}`
      )
    }

    const nextVersion = `opn-${new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14)}`
    await client.query("BEGIN")
    try {
      await client.query("TRUNCATE TABLE cadastre.opn_eup_zones")
      await client.query(
        `INSERT INTO cadastre.opn_eup_zones
         SELECT * FROM cadastre.opn_eup_zones_stg`
      )
      await client.query(
        `INSERT INTO opn.dataset_pointer (id, dataset_version, row_count, swapped_at, updated_by)
         VALUES (1, $1, $2, now(), 'ingest-opn-12-eup')
         ON CONFLICT (id) DO UPDATE SET
           dataset_version = EXCLUDED.dataset_version,
           row_count = EXCLUDED.row_count,
           swapped_at = now(),
           updated_by = EXCLUDED.updated_by`,
        [nextVersion, total]
      )
      await client.query("DELETE FROM opn.parcel_eligibility")
      await client.query("COMMIT")
      console.log(
        JSON.stringify({
          swapped: true,
          datasetVersion: nextVersion,
          rowCount: total,
          totalIngested,
        })
      )
    } catch (swapErr) {
      await client.query("ROLLBACK")
      throw swapErr
    }
  } finally {
    client.release()
    await pool.end()
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await main()
}
