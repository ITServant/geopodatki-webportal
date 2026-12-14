import { NextResponse, type NextRequest } from "next/server"
import sharp from "sharp"

import { getGeoPool } from "@/lib/geo-db"

const LAYER_CONFIG: Record<
  string,
  | undefined
  | {
      servicePath?: string
      layers?: string
      fill: string
      stroke: string
    }
> = {
  drsv_flood: {
    servicePath: "DRSV/Opozorilna_KP_new/MapServer",
    layers: "show:4016,4017,4018,4019,4028,4029",
    fill: "rgba(37, 99, 235, 0.34)",
    stroke: "#1d4ed8",
  },
  drsv_vvo: {
    servicePath: "DRSV/Varstvo_voda/MapServer",
    layers: "show:5360,5361,5362",
    fill: "rgba(13, 148, 136, 0.30)",
    stroke: "#0f766e",
  },
  geozs_landslide: {
    servicePath:
      "DRSV/Terensko_preverjeni_zemeljski_in_hribinski_plazovi__GeoZS/MapServer",
    layers: "show:4403",
    fill: "rgba(217, 119, 6, 0.34)",
    stroke: "#b45309",
  },
  arso_seismic: {
    servicePath: "DRSV/Ogrozena_obmocja/MapServer",
    layers: "show:4400",
    fill: "rgba(220, 38, 38, 0.24)",
    stroke: "#b91c1c",
  },
  zces2_road_corridors: {
    fill: "rgba(100, 116, 139, 0.32)",
    stroke: "#334155",
  },
  arso_noise_contours: {
    fill: "rgba(147, 51, 234, 0.28)",
    stroke: "#7e22ce",
  },
}

// 1x1 transparent PNG fallback when no features intersect the tile
const TRANSPARENT_1X1_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49,
  0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06,
  0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44,
  0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01, 0x0d,
  0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42,
  0x60, 0x82,
])

function parseDimParam(raw: string | null): number {
  const num = Number(raw ?? 512)
  if (!Number.isFinite(num)) return 512

  return Math.min(1024, Math.max(128, Math.round(num)))
}

function parseBbox3857(raw: string): [number, number, number, number] | null {
  const parts = raw.split(",").map(Number)
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
    return null
  }
  const [minX, minY, maxX, maxY] = parts as [number, number, number, number]
  if (maxX <= minX || maxY <= minY) return null

  return [minX, minY, maxX, maxY]
}

interface GeoJsonGeom {
  type?: string
  coordinates?: unknown
}

function ringToSvgCmds(
  ring: number[][],
  minX: number,
  minY: number,
  spanX: number,
  spanY: number,
  width: number,
  height: number
): string[] {
  if (!Array.isArray(ring) || ring.length < 3) return []
  const cmds: string[] = []
  for (const [i, pt] of ring.entries()) {
    if (!pt || pt.length < 2) continue
    const px = ((pt[0]! - minX) / spanX) * width
    const py = height - ((pt[1]! - minY) / spanY) * height
    cmds.push(`${i === 0 ? "M" : "L"}${px.toFixed(1)},${py.toFixed(1)}`)
  }
  if (cmds.length > 0) cmds.push("Z")

  return cmds
}

function ringsToSvgPath(
  rings: number[][][],
  minX: number,
  minY: number,
  spanX: number,
  spanY: number,
  width: number,
  height: number
): string {
  const cmds: string[] = []
  for (const ring of rings) {
    cmds.push(...ringToSvgCmds(ring, minX, minY, spanX, spanY, width, height))
  }

  return cmds.join(" ")
}

function geomToSvgPaths(
  geom: GeoJsonGeom,
  minX: number,
  minY: number,
  spanX: number,
  spanY: number,
  width: number,
  height: number
): string[] {
  if (!geom.type || !geom.coordinates) return []
  if (geom.type === "Polygon") {
    const p = ringsToSvgPath(
      geom.coordinates as number[][][],
      minX,
      minY,
      spanX,
      spanY,
      width,
      height
    )

    return p ? [p] : []
  }
  if (geom.type === "MultiPolygon") {
    return (geom.coordinates as number[][][][])
      .map((poly) =>
        ringsToSvgPath(poly, minX, minY, spanX, spanY, width, height)
      )
      .filter(Boolean)
  }
  if (geom.type === "GeometryCollection") {
    const geoms = (geom as { geometries?: GeoJsonGeom[] }).geometries ?? []

    return geoms.flatMap((g) =>
      geomToSvgPaths(g, minX, minY, spanX, spanY, width, height)
    )
  }

  return []
}

async function queryPostgisLayerGeoms(
  layer: string,
  bbox: [number, number, number, number]
): Promise<GeoJsonGeom[]> {
  const pool = getGeoPool()
  if (!pool) return []

  const [minX, minY, maxX, maxY] = bbox
  const envelopeSql = `ST_Transform(ST_MakeEnvelope($1, $2, $3, $4, 3857), 3794)`

  try {
    let sql: string | null = null
    let params: unknown[] = [minX, minY, maxX, maxY]

    switch (layer) {
      case "drsv_flood":
        sql = `
          SELECT ST_AsGeoJSON(ST_Transform(geom, 3857)) AS geojson
          FROM cadastre.drsv_hazards_cache
          WHERE geom IS NOT NULL
            AND hazard_domain = 'flood'
            AND ST_Intersects(geom, ${envelopeSql})
          UNION ALL
          SELECT ST_AsGeoJSON(ST_Transform(geom, 3857)) AS geojson
          FROM cadastre.protection_regime
          WHERE geom IS NOT NULL
            AND source = 'DRSV'
            AND (kind ILIKE '%poplav%' OR kind = 'flood')
            AND ST_Intersects(geom, ${envelopeSql})
          LIMIT 250`
        break
      case "drsv_vvo":
        sql = `
          SELECT ST_AsGeoJSON(ST_Transform(geom, 3857)) AS geojson
          FROM cadastre.drsv_hazards_cache
          WHERE geom IS NOT NULL
            AND hazard_domain = 'water_protection'
            AND ST_Intersects(geom, ${envelopeSql})
          UNION ALL
          SELECT ST_AsGeoJSON(ST_Transform(geom, 3857)) AS geojson
          FROM cadastre.protection_regime
          WHERE geom IS NOT NULL
            AND source = 'DRSV'
            AND (kind ILIKE '%vodovar%' OR kind = 'water_protection')
            AND ST_Intersects(geom, ${envelopeSql})
          LIMIT 250`
        break
      case "geozs_landslide":
        sql = `
          SELECT ST_AsGeoJSON(ST_Transform(geom, 3857)) AS geojson
          FROM cadastre.drsv_hazards_cache
          WHERE geom IS NOT NULL
            AND hazard_domain IN ('landslide', 'erosion', 'avalanche')
            AND ST_Intersects(geom, ${envelopeSql})
          LIMIT 250`
        break
      case "arso_seismic":
        sql = `
          SELECT ST_AsGeoJSON(ST_Transform(geom, 3857)) AS geojson
          FROM cadastre.protection_regime
          WHERE geom IS NOT NULL
            AND source = 'ARSO'
            AND ST_Intersects(geom, ${envelopeSql})
          LIMIT 250`
        break
      case "zces2_road_corridors":
        sql = `
          SELECT ST_AsGeoJSON(ST_Transform(geom, 3857)) AS geojson
          FROM cadastre.zces2_road_corridors
          WHERE geom IS NOT NULL
            AND ST_Intersects(geom, ${envelopeSql})
          LIMIT 250`
        break
      case "arso_noise_contours":
        sql = `
          SELECT ST_AsGeoJSON(ST_Transform(geom, 3857)) AS geojson
          FROM cadastre.arso_noise_contours
          WHERE geom IS NOT NULL
            AND ST_Intersects(geom, ${envelopeSql})
          LIMIT 250`
        break

      default:
        params = []
        break
    }

    if (!sql) return []
    const res = await pool.query<{ geojson: string }>(sql, params)

    return res.rows
      .map((r) => {
        try {
          return JSON.parse(r.geojson) as GeoJsonGeom
        } catch {
          return null
        }
      })
      .filter((g): g is GeoJsonGeom => g !== null)
  } catch {
    return []
  }
}

export async function GET(req: NextRequest) {
  const layer = req.nextUrl.searchParams.get("layer")?.trim() ?? ""
  const bboxRaw = req.nextUrl.searchParams.get("bbox")?.trim() ?? ""
  const width = parseDimParam(req.nextUrl.searchParams.get("width"))
  const height = parseDimParam(req.nextUrl.searchParams.get("height"))

  const cfg = LAYER_CONFIG[layer]
  const bbox = parseBbox3857(bboxRaw)
  if (!cfg || !bbox) {
    return NextResponse.json(
      { error: "Manjkajoči ali neveljavni parametri sloja." },
      { status: 400 }
    )
  }

  const geoms = await queryPostgisLayerGeoms(layer, bbox)
  if (geoms.length > 0) {
    const [minX, minY, maxX, maxY] = bbox
    const spanX = maxX - minX
    const spanY = maxY - minY
    const paths = geoms.flatMap((g) =>
      geomToSvgPaths(g, minX, minY, spanX, spanY, width, height)
    )
    if (paths.length > 0) {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${String(width)}" height="${String(height)}" viewBox="0 0 ${String(width)} ${String(height)}">${paths
        .map(
          (d) =>
            `<path d="${d}" fill="${cfg.fill}" stroke="${cfg.stroke}" stroke-width="1.5" fill-rule="evenodd"/>`
        )
        .join("")}</svg>`
      const png = await sharp(Buffer.from(svg)).png().toBuffer()

      return new NextResponse(new Uint8Array(png), {
        status: 200,
        headers: {
          "content-type": "image/png",
          "cache-control": "public, max-age=1800",
        },
      })
    }
  }

  if (cfg.servicePath && cfg.layers) {
    const upstreamUrl =
      `https://geohub.gov.si/ags/rest/services/${cfg.servicePath}/export` +
      `?bbox=${encodeURIComponent(bboxRaw)}` +
      `&bboxSR=3857&imageSR=3857` +
      `&size=${String(width)},${String(height)}` +
      `&format=png32&transparent=true&f=image&layers=${encodeURIComponent(cfg.layers)}`

    try {
      const upstream = await fetch(upstreamUrl, {
        signal: AbortSignal.timeout(2500),
        headers: { Accept: "image/png" },
      })
      if (upstream.ok) {
        const buf = new Uint8Array(await upstream.arrayBuffer())
        if (buf.byteLength >= 8 && buf[0] === 0x89 && buf[1] === 0x50) {
          return new NextResponse(Buffer.from(buf), {
            status: 200,
            headers: {
              "content-type": "image/png",
              "cache-control": "public, max-age=3600",
            },
          })
        }
      }
    } catch {
      // Fall back to transparent tile
    }
  }

  return new NextResponse(TRANSPARENT_1X1_PNG, {
    status: 200,
    headers: {
      "content-type": "image/png",
      "cache-control": "public, max-age=300",
    },
  })
}
