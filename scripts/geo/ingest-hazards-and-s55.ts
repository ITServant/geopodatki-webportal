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

async function insertGeoJsonFeatures(
  client: PgMod.Client,
  item: (typeof DRSV_ARCHIVES)[number],
  geojsonPath: string
): Promise<number> {
  const fc = JSON.parse(fs.readFileSync(geojsonPath, "utf8")) as {
    features?: { geometry?: unknown; properties?: Record<string, unknown> }[]
  }
  let count = 0
  for (const [idx, feat] of (fc.features ?? []).entries()) {
    if (!feat.geometry) continue
    const fid = `${item.key}-${String(idx)}`
    await client.query(
      `INSERT INTO cadastre.${item.table} (feature_id, layer_key, ${item.table === "drsv_vvo" ? "vvo_zone" : "hazard_class"}, label_sl, severity_rank, geom)
       VALUES ($1, $2, $3, $4, $5, ST_Multi(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON($6), 3794))))
       ON CONFLICT (feature_id) DO NOTHING`,
      [
        fid,
        item.key,
        item.key,
        item.labelSl,
        item.severityRank,
        JSON.stringify(feat.geometry),
      ]
    )
    count++
  }

  return count
}

async function tryDownloadDrsvArchives(client: PgMod.Client): Promise<void> {
  const scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), "s62b-hazards-"))
  try {
    for (const item of DRSV_ARCHIVES) {
      try {
        const res = await fetch(item.url, {
          headers: { "user-agent": USER_AGENT },
          signal: AbortSignal.timeout(8000),
          redirect: "follow",
        })
        if (!res.ok) {
          console.warn(
            `[S62b] ${item.key} skipped (HTTP ${String(res.status)} from ${res.url})`
          )
          continue
        }
        const zipPath = path.join(scratchDir, `${item.key}.zip`)
        const buf = Buffer.from(await res.arrayBuffer())
        fs.writeFileSync(zipPath, buf)
        const geojsonPath = path.join(scratchDir, `${item.key}.geojson`)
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

    await tryDownloadDrsvArchives(client)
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
