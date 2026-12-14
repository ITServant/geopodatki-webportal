import { NextResponse, type NextRequest } from "next/server"

import { getGeoPool } from "@/lib/geo-db"

const SUPPORTED_LAYERS = new Set([
  "drsv_flood",
  "drsv_vvo",
  "geozs_landslide",
  "arso_seismic",
  "zces2_road_corridors",
  "arso_noise_contours",
])

export async function GET(req: NextRequest) {
  const layer = req.nextUrl.searchParams.get("layer")?.trim() ?? ""
  const bboxRaw = req.nextUrl.searchParams.get("bbox")?.trim() ?? ""
  if (!SUPPORTED_LAYERS.has(layer) || !bboxRaw) {
    return NextResponse.json(
      { error: "Manjkajoči ali neveljavni parametri sloja." },
      { status: 400 }
    )
  }

  const parts = bboxRaw.split(",").map(Number)
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
    return NextResponse.json(
      { error: "Neveljaven parameter bbox (minLon,minLat,maxLon,maxLat)." },
      { status: 400 }
    )
  }

  const [minLon, minLat, maxLon, maxLat] = parts as [
    number,
    number,
    number,
    number,
  ]
  const pool = getGeoPool()
  if (!pool) {
    return NextResponse.json(
      { type: "FeatureCollection", features: [] },
      { status: 200, headers: { "Cache-Control": "public, max-age=60" } }
    )
  }

  const envSql = `ST_Transform(ST_MakeEnvelope($1, $2, $3, $4, 4326), 3794)`
  let sql = ""
  switch (layer) {
    case "drsv_flood":
      sql = `
        SELECT label_sl AS label, severity_rank AS severity, ST_AsGeoJSON(ST_Transform(geom, 4326)) AS geojson
        FROM cadastre.drsv_flood
        WHERE ST_Intersects(geom, ${envSql})
        UNION ALL
        SELECT label_sl AS label, severity_rank AS severity, ST_AsGeoJSON(ST_Transform(geom, 4326)) AS geojson
        FROM cadastre.drsv_hazards_cache
        WHERE geom IS NOT NULL AND hazard_domain = 'flood' AND ST_Intersects(geom, ${envSql})
        LIMIT 300`
      break
    case "drsv_vvo":
      sql = `
        SELECT label_sl AS label, severity_rank AS severity, ST_AsGeoJSON(ST_Transform(geom, 4326)) AS geojson
        FROM cadastre.drsv_vvo
        WHERE ST_Intersects(geom, ${envSql})
        UNION ALL
        SELECT label_sl AS label, severity_rank AS severity, ST_AsGeoJSON(ST_Transform(geom, 4326)) AS geojson
        FROM cadastre.drsv_hazards_cache
        WHERE geom IS NOT NULL AND hazard_domain = 'water_protection' AND ST_Intersects(geom, ${envSql})
        LIMIT 300`
      break
    case "geozs_landslide":
      sql = `
        SELECT label_sl AS label, severity_rank AS severity, ST_AsGeoJSON(ST_Transform(geom, 4326)) AS geojson
        FROM cadastre.geozs_landslide
        WHERE ST_Intersects(geom, ${envSql})
        UNION ALL
        SELECT label_sl AS label, severity_rank AS severity, ST_AsGeoJSON(ST_Transform(geom, 4326)) AS geojson
        FROM cadastre.drsv_hazards_cache
        WHERE geom IS NOT NULL AND hazard_domain IN ('landslide', 'erosion', 'avalanche') AND ST_Intersects(geom, ${envSql})
        LIMIT 300`
      break
    case "arso_seismic":
      sql = `
        SELECT label_sl AS label, severity_rank AS severity, ST_AsGeoJSON(ST_Transform(geom, 4326)) AS geojson
        FROM cadastre.arso_seismic
        WHERE ST_Intersects(geom, ${envSql})
        UNION ALL
        SELECT name_sl AS label, 2 AS severity, ST_AsGeoJSON(ST_Transform(geom, 4326)) AS geojson
        FROM cadastre.protection_regime
        WHERE geom IS NOT NULL AND source = 'ARSO' AND ST_Intersects(geom, ${envSql})
        LIMIT 300`
      break
    case "zces2_road_corridors":
      sql = `
        SELECT COALESCE(road_name, road_category) AS label, 2 AS severity, ST_AsGeoJSON(ST_Transform(geom, 4326)) AS geojson
        FROM cadastre.zces2_road_corridors
        WHERE geom IS NOT NULL AND ST_Intersects(geom, ${envSql})
        LIMIT 300`
      break
    case "arso_noise_contours":
      sql = `
        SELECT (indicator || ' ' || db_low || ' dB') AS label, 2 AS severity, ST_AsGeoJSON(ST_Transform(geom, 4326)) AS geojson
        FROM cadastre.arso_noise_contours
        WHERE geom IS NOT NULL AND ST_Intersects(geom, ${envSql})
        LIMIT 300`
      break
  }

  try {
    const res = await pool.query<{
      label: string
      severity: number
      geojson: string
    }>(sql, [minLon, minLat, maxLon, maxLat])

    const features = res.rows
      .map((r) => {
        try {
          return {
            type: "Feature" as const,
            properties: {
              layer,
              label: r.label,
              severity: r.severity,
            },
            geometry: JSON.parse(r.geojson) as unknown,
          }
        } catch {
          return null
        }
      })
      .filter((f): f is NonNullable<typeof f> => f !== null)

    return NextResponse.json(
      { type: "FeatureCollection", features },
      { headers: { "Cache-Control": "public, max-age=1800" } }
    )
  } catch {
    return NextResponse.json(
      { type: "FeatureCollection", features: [] },
      { headers: { "Cache-Control": "public, max-age=60" } }
    )
  }
}
