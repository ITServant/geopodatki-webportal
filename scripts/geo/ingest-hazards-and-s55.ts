/**
 * S62b: Idempotent Ingestion Runner for Self-Hosted Hazard Layers & S55 Datasets
 *
 * - Ensures cadastre.drsv_flood, cadastre.drsv_vvo, cadastre.geozs_landslide,
 *   and cadastre.arso_seismic (EPSG:3794 + GIST) exist.
 * - Attempts official DRSV / GeoZS / ARSO archive downloads (handling HTTP 302
 *   redirects and logging upstream 403/503/timeouts gracefully).
 * - Downloads and ingests live DRSI Digitalna os državnih cest (osdc2026.json)
 *   from podatki.gov.si into cadastre.zces2_road_corridors with ZCes-2 buffers.
 *
 * Usage:
 *   DATABASE_URL_GEO=postgresql://... node --experimental-strip-types scripts/geo/ingest-hazards-and-s55.ts
 */

import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import fs from "node:fs"
import { createRequire } from "node:module"
import os from "node:os"
import path from "node:path"
import process from "node:process"

import type * as PgMod from "pg"

const require = createRequire(
  path.join(process.cwd(), "packages/db/package.json")
)
const { Client } = require("pg") as typeof PgMod

const USER_AGENT = "geopodatki.si/1.0 (+https://geopodatki.si)"
const CURL_USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) Gecko/20100101 Firefox/133.0"

const EFEHR_ESHM20_URL =
  "https://efehr-services.ethz.ch/hazard/api/v1/maps/area?lon_min=13.3&lat_min=45.4&lon_max=16.6&lat_max=46.9&modelid=81&imt=PGA&poe=0.002103&timespan=1&aggregationtype=ordinal&aggregationlevel=0.5"

const OSDC_JSON_URL =
  "https://podatki.gov.si/dataset/1b2268f8-a269-4587-b844-736bd2d9b308/resource/1daae66f-7fd9-40e3-8a3a-5cfa7bb2f7a3/download/osdc2026.json"

const DRSV_ARCHIVES = [
  {
    key: "drsv_flood_q10",
    table: "drsv_flood",
    url: "https://www.statika.evode.gov.si/fileadmin/vodkat/DRSV_OPKP_POGOSTE_POPL.zip",
    labelSl: "Območje pogostih poplav (Q10)",
    severityRank: 4,
  },
  {
    key: "drsv_flood_q100",
    table: "drsv_flood",
    url: "https://www.statika.evode.gov.si/fileadmin/vodkat/DRSV_OPKP_REDKE_POPL.zip",
    labelSl: "Območje redkih poplav (Q100)",
    severityRank: 3,
  },
  {
    key: "drsv_flood_q500",
    table: "drsv_flood",
    url: "https://www.statika.evode.gov.si/fileadmin/vodkat/DRSV_OPKP_ZR_POPL.zip",
    labelSl: "Območje zelo redkih poplav (Q500)",
    severityRank: 2,
  },
  {
    key: "drsv_vvo_state",
    table: "drsv_vvo",
    url: "https://www.statika.evode.gov.si/fileadmin/vodkat/DRSV_VVO_DRZ_OBM.zip",
    labelSl: "Državno vodovarstveno območje (VVO)",
    severityRank: 3,
  },
  {
    key: "drsv_vvo_muni",
    table: "drsv_vvo",
    url: "https://www.statika.evode.gov.si/fileadmin/vodkat/DRSV_VVO_OBC_OBM.zip",
    labelSl: "Občinsko vodovarstveno območje (VVO)",
    severityRank: 2,
  },
  {
    key: "geozs_landslide_opk",
    table: "geozs_landslide",
    url: "https://www.statika.evode.gov.si/fileadmin/vodkat/DRSV_Opk_Plazovi_skupna.zip",
    labelSl: "Opozorilna karta plazovitosti (GeoZS/DRSV)",
    severityRank: 2,
  },
] as const

function loadDatabaseUrlGeo(): string {
  const fromEnv = process.env.DATABASE_URL_GEO?.trim()
  if (fromEnv) return fromEnv

  for (const rel of ["apps/ui/.env.local", ".env"]) {
    const p = path.join(process.cwd(), rel)
    if (!fs.existsSync(p)) continue
    const lines = fs.readFileSync(p, "utf8").split(/\r?\n/)
    for (const line of lines) {
      if (line.startsWith("DATABASE_URL_GEO=")) {
        return line
          .slice("DATABASE_URL_GEO=".length)
          .trim()
          .replaceAll(/^['"]|['"]$/g, "")
      }
    }
  }
  throw new Error("DATABASE_URL_GEO is not set")
}

function mapRoadCategory(kat: string): {
  category:
    | "avtocesta"
    | "hitra_cesta"
    | "glavna_cesta"
    | "regionalna_cesta"
    | "lokalna_cesta"
  widthM: number
  operator: "DARS" | "DRSI"
} {
  const upper = kat.trim().toUpperCase()
  if (upper === "AC") {
    return { category: "avtocesta", widthM: 40, operator: "DARS" }
  }
  if (upper === "HC") {
    return { category: "hitra_cesta", widthM: 35, operator: "DARS" }
  }
  if (upper.startsWith("G")) {
    return { category: "glavna_cesta", widthM: 25, operator: "DRSI" }
  }
  if (upper.startsWith("R")) {
    return { category: "regionalna_cesta", widthM: 15, operator: "DRSI" }
  }

  return { category: "lokalna_cesta", widthM: 10, operator: "DRSI" }
}

interface EsriRoadFeature {
  attributes?: {
    OBJECTID?: number
    ID?: number
    KATEGORIJA?: string
    CESTA?: string
    ODSEK?: string
    ODSEK_IME?: string
  }
  geometry?: {
    paths?: number[][][]
  }
}

async function ingestZces2FromPodatkiGov(
  client: PgMod.Client
): Promise<number> {
  console.info(
    "[S62b] Fetching DRSI Digitalna os državnih cest (osdc2026.json)..."
  )
  const res = await fetch(OSDC_JSON_URL, {
    headers: { "user-agent": USER_AGENT, accept: "application/json" },
    signal: AbortSignal.timeout(30_000),
  })
  if (!res.ok) {
    console.warn(`[S62b] osdc2026.json returned HTTP ${String(res.status)}`)

    return 0
  }

  const payload = (await res.json()) as { features?: EsriRoadFeature[] }
  const features = payload.features ?? []
  console.info(`[S62b] Downloaded ${String(features.length)} road segments.`)

  const now = new Date()
  const asOf = now.toISOString().slice(0, 10)
  const batchSize = 150
  let upserted = 0

  for (let i = 0; i < features.length; i += batchSize) {
    const chunk = features.slice(i, i + batchSize)
    const ids: string[] = []
    const cats: string[] = []
    const codes: (string | null)[] = []
    const names: (string | null)[] = []
    const ops: string[] = []
    const widths: number[] = []
    const geojsons: string[] = []

    for (const f of chunk) {
      const paths = f.geometry?.paths
      if (paths && paths.length > 0) {
        const attrs = f.attributes ?? {}
        const oid = attrs.OBJECTID ?? attrs.ID ?? i + ids.length
        const { category, widthM, operator } = mapRoadCategory(
          attrs.KATEGORIJA ?? ""
        )
        ids.push(`drsi-osdc-${String(oid)}`)
        cats.push(category)
        codes.push(attrs.CESTA?.trim() || null)
        names.push(attrs.ODSEK_IME?.trim() || null)
        ops.push(operator)
        widths.push(widthM)
        geojsons.push(
          JSON.stringify({
            type: "MultiLineString",
            coordinates: paths.map((p) => p.map((pt) => [pt[0], pt[1]])),
          })
        )
      }
    }

    if (ids.length === 0) continue

    await client.query(
      `INSERT INTO cadastre.zces2_road_corridors (
         corridor_id, road_category, road_code, road_name, operator, corridor_width_m, geom, as_of
       )
       SELECT
         u.corridor_id,
         u.road_category,
         u.road_code,
         u.road_name,
         u.operator,
         u.corridor_width_m,
         ST_Multi(ST_Buffer(ST_SetSRID(ST_GeomFromGeoJSON(u.geojson), 3794), u.corridor_width_m)),
         $8::date
       FROM unnest(
         $1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::double precision[], $7::text[]
       ) AS u(corridor_id, road_category, road_code, road_name, operator, corridor_width_m, geojson)
       ON CONFLICT (corridor_id) DO UPDATE SET
         road_category = EXCLUDED.road_category,
         road_code = EXCLUDED.road_code,
         road_name = EXCLUDED.road_name,
         operator = EXCLUDED.operator,
         corridor_width_m = EXCLUDED.corridor_width_m,
         geom = EXCLUDED.geom,
         as_of = EXCLUDED.as_of`,
      [ids, cats, codes, names, ops, widths, geojsons, asOf]
    )
    upserted += ids.length
  }

  await client.query(
    `INSERT INTO cadastre.dataset_snapshot (
       dataset_key, source, as_of, cadence_days, row_count, snapshot_id, updated_at
     ) VALUES ('zces2_road_corridors', 'DRSI / DARS ZCes-2 (podatki.gov.si)', $1::date, 90, $2, $3::uuid, now())
     ON CONFLICT (dataset_key) DO UPDATE SET
       source = EXCLUDED.source,
       as_of = EXCLUDED.as_of,
       row_count = EXCLUDED.row_count,
       snapshot_id = EXCLUDED.snapshot_id,
       updated_at = now()`,
    [asOf, upserted, randomUUID()]
  )

  return upserted
}

function landslideClassFromDn(dn: number): null | {
  hazardClass: string
  labelSl: string
  severityRank: number
} {
  switch (dn) {
    case 2:
      return {
        hazardClass: "geozs_landslide_low",
        labelSl:
          "Opozorilna karta plazovitosti – majhna verjetnost (GeoZS/DRSV)",
        severityRank: 1,
      }
    case 3:
      return {
        hazardClass: "geozs_landslide_medium",
        labelSl:
          "Opozorilna karta plazovitosti – srednja verjetnost (GeoZS/DRSV)",
        severityRank: 2,
      }
    case 4:
      return {
        hazardClass: "geozs_landslide_high",
        labelSl:
          "Opozorilna karta plazovitosti – velika verjetnost (GeoZS/DRSV)",
        severityRank: 3,
      }
    case 5:
      return {
        hazardClass: "geozs_landslide_very_high",
        labelSl:
          "Opozorilna karta plazovitosti – zelo velika verjetnost (GeoZS/DRSV)",
        severityRank: 4,
      }

    default:
      return null
  }
}

async function insertGeoJsonFeatures(
  client: PgMod.Client,
  item: (typeof DRSV_ARCHIVES)[number],
  geojsonPath: string
): Promise<number> {
  const fc = JSON.parse(fs.readFileSync(geojsonPath, "utf8")) as {
    features?: { geometry?: unknown; properties?: Record<string, unknown> }[]
  }
  const features = fc.features ?? []
  const batchSize = 250
  let count = 0

  for (let i = 0; i < features.length; i += batchSize) {
    const chunk = features.slice(i, i + batchSize)
    const fids: string[] = []
    const layerKeys: string[] = []
    const classes: string[] = []
    const labels: string[] = []
    const ranks: number[] = []
    const geojsons: string[] = []

    for (const [offset, feat] of chunk.entries()) {
      if (feat.geometry) {
        const idx = i + offset
        let hazardClass: string = item.key
        let labelSl: string = item.labelSl
        let severityRank: number = item.severityRank
        let includeFeature = true

        if (item.key === "geozs_landslide_opk") {
          const dn = Number(feat.properties?.DN ?? 0)
          const mapped = landslideClassFromDn(dn)
          if (mapped) {
            hazardClass = mapped.hazardClass
            labelSl = mapped.labelSl
            severityRank = mapped.severityRank
          } else {
            includeFeature = false
          }
        }

        if (includeFeature) {
          fids.push(`${item.key}-${String(idx)}`)
          layerKeys.push(item.key)
          classes.push(hazardClass)
          labels.push(labelSl)
          ranks.push(severityRank)
          geojsons.push(JSON.stringify(feat.geometry))
        }
      }
    }

    if (fids.length === 0) continue

    await client.query(
      `INSERT INTO cadastre.${item.table} (
         feature_id, layer_key, ${item.table === "drsv_vvo" ? "vvo_zone" : "hazard_class"}, label_sl, severity_rank, geom
       )
       SELECT
         u.feature_id,
         u.layer_key,
         u.hazard_class,
         u.label_sl,
         u.severity_rank,
         ST_Multi(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(u.geojson), 3794)))
       FROM unnest(
         $1::text[], $2::text[], $3::text[], $4::text[], $5::integer[], $6::text[]
       ) AS u(feature_id, layer_key, hazard_class, label_sl, severity_rank, geojson)
       ON CONFLICT (feature_id) DO NOTHING`,
      [fids, layerKeys, classes, labels, ranks, geojsons]
    )
    count += fids.length
  }

  return count
}

function resolveLocalDir(): string | null {
  const args = process.argv.slice(2)
  for (let i = 0; i < args.length; i++) {
    const arg = args.at(i)
    const nextArg = args.at(i + 1)
    if (arg === "--local-dir" && nextArg) {
      return path.resolve(nextArg)
    }
    if (arg?.startsWith("--local-dir=")) {
      return path.resolve(arg.slice("--local-dir=".length))
    }
  }
  const envDir = process.env.HAZARDS_LOCAL_DIR?.trim()

  return envDir ? path.resolve(envDir) : null
}

function downloadWithCurl(url: string, destPath: string): void {
  execFileSync(
    "/usr/bin/curl",
    [
      "-fsSL",
      "--http1.1",
      "-k",
      "-A",
      CURL_USER_AGENT,
      "--max-time",
      "60",
      "-o",
      destPath,
      url,
    ],
    { stdio: "pipe" }
  )
}

async function tryDownloadDrsvArchives(
  client: PgMod.Client,
  localDir: string | null
): Promise<void> {
  const scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), "s62b-hazards-"))
  try {
    for (const item of DRSV_ARCHIVES) {
      try {
        const zipPath = path.join(scratchDir, `${item.key}.zip`)
        const parsedUrl = new URL(item.url)
        const urlFilename = path.basename(parsedUrl.pathname)
        const localCandidates = localDir
          ? [
              path.join(localDir, `${item.key}.zip`),
              path.join(localDir, urlFilename),
            ]
          : []
        const existingLocal = localCandidates.find((p) => fs.existsSync(p))

        if (existingLocal) {
          fs.copyFileSync(existingLocal, zipPath)
          console.info(
            `[S62b] ${item.key} using local archive ${existingLocal}`
          )
        } else {
          downloadWithCurl(item.url, zipPath)
        }

        const geojsonPath = path.join(scratchDir, `${item.key}.geojson`)
        if (item.key === "geozs_landslide_opk") {
          execFileSync(
            "/usr/bin/docker",
            [
              "run",
              "--rm",
              "-v",
              `${scratchDir}:/data`,
              "ghcr.io/osgeo/gdal:alpine-small-latest",
              "sh",
              "-c",
              `gdalwarp -q -tr 250 250 -r mode /vsizip//data/${item.key}.zip/DRSV_Opk_Plazovi_skupna/Slovenija_SKUPNA.tif /data/${item.key}_down.tif && gdal raster polygonize -f GeoJSON /data/${item.key}_down.tif /data/${item.key}.geojson`,
            ],
            { stdio: "pipe" }
          )
        } else {
          execFileSync(
            "/usr/bin/docker",
            [
              "run",
              "--rm",
              "-v",
              `${scratchDir}:/data`,
              "ghcr.io/osgeo/gdal:alpine-small-latest",
              "ogr2ogr",
              "-f",
              "GeoJSON",
              "-t_srs",
              "EPSG:3794",
              `/data/${item.key}.geojson`,
              `/vsizip//data/${item.key}.zip`,
            ],
            { stdio: "pipe" }
          )
        }
        if (fs.existsSync(geojsonPath)) {
          const count = await insertGeoJsonFeatures(client, item, geojsonPath)
          console.info(
            `[S62b] Ingested ${String(count)} rows into ${item.table} (${item.key})`
          )
        }
      } catch (err) {
        console.warn(
          `[S62b] ${item.key} upstream unreachable (${(err as Error).message})`
        )
      }
    }
  } finally {
    fs.rmSync(scratchDir, { recursive: true, force: true })
  }
}

interface EfehrMapPoint {
  lon: number
  lat: number
  value: number
}

function seismicSeverityRank(pgaG: number): number {
  if (pgaG >= 0.25) return 4
  if (pgaG >= 0.2) return 3
  if (pgaG >= 0.125) return 2

  return 1
}

async function ingestArsoSeismic(client: PgMod.Client): Promise<number> {
  console.info(
    "[S62b] Fetching ESHM20 seismic hazard PGA grid (475-yr return period, EC8)..."
  )
  const scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), "s62b-seismic-"))
  try {
    const outPath = path.join(scratchDir, "eshm20-pga.json")
    downloadWithCurl(EFEHR_ESHM20_URL, outPath)
    const payload = JSON.parse(fs.readFileSync(outPath, "utf8")) as {
      points?: EfehrMapPoint[]
    }
    const points = (payload.points ?? []).filter(
      (p) =>
        Number.isFinite(p.lon) &&
        Number.isFinite(p.lat) &&
        Number.isFinite(p.value)
    )
    if (points.length === 0) {
      console.warn("[S62b] ESHM20 seismic grid returned 0 points.")

      return 0
    }

    const batchSize = 200
    let upserted = 0
    for (let i = 0; i < points.length; i += batchSize) {
      const chunk = points.slice(i, i + batchSize)
      const fids: string[] = []
      const pgas: number[] = []
      const labels: string[] = []
      const ranks: number[] = []
      const minLons: number[] = []
      const minLats: number[] = []
      const maxLons: number[] = []
      const maxLats: number[] = []

      for (const p of chunk) {
        const pga = Math.round(p.value * 10_000) / 10_000
        fids.push(`eshm20-pga-${p.lat.toFixed(2)}-${p.lon.toFixed(2)}`)
        pgas.push(pga)
        labels.push(`Potresna nevarnost (ESHM20 PGA ${pga.toFixed(3)} g)`)
        ranks.push(seismicSeverityRank(pga))
        minLons.push(p.lon - 0.05)
        minLats.push(p.lat - 0.05)
        maxLons.push(p.lon + 0.05)
        maxLats.push(p.lat + 0.05)
      }

      await client.query(
        `INSERT INTO cadastre.arso_seismic (
           feature_id, layer_key, pga_g, label_sl, severity_rank, geom
         )
         SELECT
           u.feature_id,
           'arso_seismic',
           u.pga_g,
           u.label_sl,
           u.severity_rank,
           ST_Multi(ST_Transform(ST_MakeEnvelope(u.min_lon, u.min_lat, u.max_lon, u.max_lat, 4326), 3794))
         FROM unnest(
           $1::text[], $2::double precision[], $3::text[], $4::integer[],
           $5::double precision[], $6::double precision[], $7::double precision[], $8::double precision[]
         ) AS u(feature_id, pga_g, label_sl, severity_rank, min_lon, min_lat, max_lon, max_lat)
         ON CONFLICT (feature_id) DO UPDATE SET
           pga_g = EXCLUDED.pga_g,
           label_sl = EXCLUDED.label_sl,
           severity_rank = EXCLUDED.severity_rank,
           geom = EXCLUDED.geom,
           as_of = CURRENT_DATE,
           updated_at = now()`,
        [fids, pgas, labels, ranks, minLons, minLats, maxLons, maxLats]
      )
      upserted += fids.length
    }

    return upserted
  } catch (err) {
    console.warn(
      `[S62b] arso_seismic upstream unreachable (${(err as Error).message})`
    )

    return 0
  } finally {
    fs.rmSync(scratchDir, { recursive: true, force: true })
  }
}

async function main() {
  const dbUrl = loadDatabaseUrlGeo()
  const client = new Client({ connectionString: dbUrl })
  await client.connect()
  try {
    const ddlPath = path.join(
      process.cwd(),
      "packages/mod-cadastre/drizzle/0010_s62b_hazard_layers.sql"
    )
    await client.query(fs.readFileSync(ddlPath, "utf8"))
    console.info(
      "[S62b] Ensured 0010_s62b_hazard_layers.sql tables & GIST indexes."
    )

    const localDir = resolveLocalDir()
    await tryDownloadDrsvArchives(client, localDir)
    const seismicCount = await ingestArsoSeismic(client)
    console.info(`[S62b] Upserted ${String(seismicCount)} seismic PGA cells.`)
    const roadCount = await ingestZces2FromPodatkiGov(client)
    console.info(`[S62b] Upserted ${String(roadCount)} ZCes-2 road corridors.`)

    const tables = [
      "drsv_flood",
      "drsv_vvo",
      "geozs_landslide",
      "arso_seismic",
      "zces2_road_corridors",
      "mope_eiz",
      "arso_noise_contours",
    ]
    for (const t of tables) {
      const r = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM cadastre.${t}`
      )
      console.info(`[S62b] cadastre.${t}: ${r.rows[0]?.n ?? "0"} rows`)
    }
  } finally {
    await client.end()
  }
}

await main()
