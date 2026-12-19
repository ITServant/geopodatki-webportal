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

/**
 * Fetches EUP+NRP polygons from MNVP PIS WFS 2.0.0 (`SI.MNVP.PA:NRP_OPN`)
 * for a given EPSG:3794 bounding box in pages.
 */
export async function fetchMnvpNrpEupFeatures(bbox3794, options = {}) {
  const fetchFn = options.fetchFn ?? fetch
  const pageSize = options.pageSize ?? 500
  const maxPages = options.maxPages ?? 10
  const bboxParam = `${bbox3794.join(",")},EPSG:3794`
  const allFeatures = []

  for (let page = 0; page < maxPages; page += 1) {
    const startIndex = page * pageSize
    const url =
      `${MNVP_WFS_BASE_URL}` +
      `?service=WFS&version=2.0.0&request=GetFeature` +
      `&typeNames=${encodeURIComponent("SI.MNVP.PA:NRP_OPN")}` +
      `&outputFormat=application/json` +
      `&bbox=${encodeURIComponent(bboxParam)}` +
      `&count=${String(pageSize)}&startIndex=${String(startIndex)}`

    const res = await fetchFn(url, { signal: AbortSignal.timeout(20_000) })
    if (!res.ok) {
      throw new Error(`MNVP WFS returned HTTP ${String(res.status)}`)
    }
    const json = await res.json()
    const features = Array.isArray(json?.features) ? json.features : []
    allFeatures.push(...features)
    if (features.length < pageSize) {
      break
    }
  }

  return allFeatures
}

export async function upsertCityEupZones(client, city, features) {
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
      `INSERT INTO cadastre.opn_eup_zones (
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
         eup_name = COALESCE(EXCLUDED.eup_name, cadastre.opn_eup_zones.eup_name),
         nrp_detail = COALESCE(EXCLUDED.nrp_detail, cadastre.opn_eup_zones.nrp_detail),
         opn_act_ref = EXCLUDED.opn_act_ref,
         uradni_list_ref = EXCLUDED.uradni_list_ref,
         source_url = EXCLUDED.source_url,
         effective_from = COALESCE(EXCLUDED.effective_from, cadastre.opn_eup_zones.effective_from),
         geom = ST_Multi(ST_Union(cadastre.opn_eup_zones.geom, EXCLUDED.geom)),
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
  try {
    for (const city of OPN_12_MESTNE_OBCINE) {
      try {
        const features = await fetchMnvpNrpEupFeatures(city.bbox3794)
        const count = await upsertCityEupZones(pool, city, features)
        console.log(
          JSON.stringify({
            city: city.shortName,
            code: city.code,
            fetched: features.length,
            upserted: count,
          })
        )
      } catch (err) {
        console.warn(
          JSON.stringify({
            city: city.shortName,
            code: city.code,
            error: err instanceof Error ? err.message : String(err),
          })
        )
      }
    }

    // D14: invalidate the Deep-OPN eligibility cache after every EUP ingest,
    // so Map / /analiza / checkout / export-pdf recompute against new polygons.
    await pool.query("DELETE FROM opn.parcel_eligibility")
  } finally {
    await pool.end()
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await main()
}
