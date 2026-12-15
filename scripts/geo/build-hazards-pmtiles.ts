/**
 * S62b: Build spec-compliant PMTiles v3 vector archive (`hazards.pmtiles`, zoom 6..15)
 * from PostGIS hazard & ZCes-2 layers and upload to TrueNAS RustFS (`geopodatki-tiles`).
 *
 * Usage:
 *   node --experimental-strip-types scripts/geo/build-hazards-pmtiles.ts
 */

import fs from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import process from "node:process"
import zlib from "node:zlib"

import type * as S3Mod from "@aws-sdk/client-s3"
import type * as PgMod from "pg"
import type * as PmtilesMod from "pmtiles"

const dbRequire = createRequire(
  path.join(process.cwd(), "packages/db/package.json")
)
const uiRequire = createRequire(
  path.join(process.cwd(), "apps/ui/package.json")
)
const { Client } = dbRequire("pg") as typeof PgMod
const { S3Client, PutObjectCommand } = uiRequire(
  "@aws-sdk/client-s3"
) as typeof S3Mod
const { PMTiles, Compression, TileType, zxyToTileId } = uiRequire(
  "pmtiles"
) as typeof PmtilesMod

class PbWriter {
  private buf: number[] = []
  writeVarint(val: number): void {
    let v = Math.trunc(val)
    if (v < 0) v = 0x1_00_00_00_00 + v
    while (v >= 0x80) {
      this.buf.push((v & 0x7f) | 0x80)
      v = Math.floor(v / 128)
    }
    this.buf.push(v)
  }

  writeVarintField(tag: number, val: number): void {
    this.writeVarint(tag << 3)
    this.writeVarint(val)
  }

  writeBytesField(tag: number, bytes: Uint8Array): void {
    this.writeVarint((tag << 3) | 2)
    this.writeVarint(bytes.length)
    for (const b of bytes) this.buf.push(b)
  }

  writeStringField(tag: number, str: string): void {
    this.writeBytesField(tag, Buffer.from(str, "utf8"))
  }

  finish(): Uint8Array {
    return Uint8Array.from(this.buf)
  }
}

function loadEnvVar(key: string): string {
  const fromEnv = process.env[key]?.trim()
  if (fromEnv) return fromEnv
  for (const rel of ["apps/ui/.env.local", ".env"]) {
    const p = path.join(process.cwd(), rel)
    if (!fs.existsSync(p)) continue
    for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
      if (line.startsWith(`${key}=`)) {
        return line
          .slice(key.length + 1)
          .trim()
          .replaceAll(/^['"]|['"]$/g, "")
      }
    }
  }
  throw new Error(`${key} is not set`)
}

interface GeoFeature {
  layer: string
  label: string
  severity: number
  rings: [number, number][][]
  bbox: [number, number, number, number]
}

function lonToTileX(lon: number, z: number): number {
  return Math.floor(((lon + 180) / 360) * (1 << z))
}

function latToTileY(lat: number, z: number): number {
  const rad = (lat * Math.PI) / 180

  return Math.floor(
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * (1 << z)
  )
}

function projectToTile(
  lon: number,
  lat: number,
  z: number,
  tx: number,
  ty: number,
  extent = 4096
): [number, number] {
  const n = 1 << z
  const x = ((lon + 180) / 360) * n - tx
  const rad = (lat * Math.PI) / 180
  const y =
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n - ty

  return [Math.round(x * extent), Math.round(y * extent)]
}

function zigzag(n: number): number {
  return (n << 1) ^ (n >> 31)
}

function encodeRingCmds(pts: [number, number][]): number[] {
  if (pts.length < 3) return []
  const cmds: number[] = []
  let cx = 0
  let cy = 0
  const x0 = pts[0]![0]
  const y0 = pts[0]![1]
  cmds.push((1 & 0x7) | (1 << 3), zigzag(x0 - cx), zigzag(y0 - cy))
  cx = x0
  cy = y0

  const linePts = pts.slice(1)
  if (linePts.length > 0) {
    cmds.push((2 & 0x7) | (linePts.length << 3))
    for (const [px, py] of linePts) {
      cmds.push(zigzag(px - cx), zigzag(py - cy))
      cx = px
      cy = py
    }
  }
  cmds.push((7 & 0x7) | (1 << 3))

  return cmds
}

function encodeMvtLayerFeatures(
  features: GeoFeature[],
  z: number,
  tx: number,
  ty: number,
  extent: number
): {
  valStrs: string[]
  valNums: number[]
  encodedFeatures: { tags: number[]; geom: number[]; id: number }[]
} {
  const valStrs: string[] = []
  const valStrIdx = new Map<string, number>()
  const valNums: number[] = []
  const valNumIdx = new Map<number, number>()

  const getStrValIdx = (s: string): number => {
    let idx = valStrIdx.get(s)
    if (idx === undefined) {
      idx = valStrs.length
      valStrs.push(s)
      valStrIdx.set(s, idx)
    }

    return idx
  }
  const getNumValIdx = (n: number): number => {
    let idx = valNumIdx.get(n)
    if (idx === undefined) {
      idx = valNums.length
      valNums.push(n)
      valNumIdx.set(n, idx)
    }

    return valStrs.length + idx
  }

  const encodedFeatures: { tags: number[]; geom: number[]; id: number }[] = []
  let fid = 1
  for (const f of features) {
    const geom: number[] = []
    for (const ring of f.rings) {
      const proj = ring.map(([lon, lat]) =>
        projectToTile(lon, lat, z, tx, ty, extent)
      )
      for (const c of encodeRingCmds(proj)) geom.push(c)
    }
    if (geom.length > 0) {
      encodedFeatures.push({
        id: fid++,
        tags: [0, getStrValIdx(f.label), 1, getNumValIdx(f.severity)],
        geom,
      })
    }
  }

  return { valStrs, valNums, encodedFeatures }
}

function encodeMvtLayers(
  layersMap: Map<string, GeoFeature[]>,
  z: number,
  tx: number,
  ty: number
): Uint8Array {
  const tilePbf = new PbWriter()
  const extent = 4096

  for (const [layerName, features] of layersMap) {
    const { valStrs, valNums, encodedFeatures } = encodeMvtLayerFeatures(
      features,
      z,
      tx,
      ty,
      extent
    )
    if (encodedFeatures.length === 0) continue

    const keys: string[] = ["label", "severity"]
    const layerPbf = new PbWriter()
    layerPbf.writeVarintField(15, 2) // version 2
    layerPbf.writeStringField(1, layerName)
    layerPbf.writeVarintField(5, extent)

    for (const k of keys) layerPbf.writeStringField(3, k)

    for (const s of valStrs) {
      const vp = new PbWriter()
      vp.writeStringField(1, s)
      layerPbf.writeBytesField(4, vp.finish())
    }
    for (const n of valNums) {
      const vp = new PbWriter()
      vp.writeVarintField(4, n) // int_value
      layerPbf.writeBytesField(4, vp.finish())
    }

    for (const ef of encodedFeatures) {
      const fp = new PbWriter()
      fp.writeVarintField(1, ef.id)
      // packed tags
      const tp = new PbWriter()
      for (const t of ef.tags) tp.writeVarint(t)
      fp.writeBytesField(2, tp.finish())
      fp.writeVarintField(3, 3) // Polygon
      const gp = new PbWriter()
      for (const g of ef.geom) gp.writeVarint(g)
      fp.writeBytesField(4, gp.finish())
      layerPbf.writeBytesField(2, fp.finish())
    }

    tilePbf.writeBytesField(3, layerPbf.finish())
  }

  return tilePbf.finish()
}

function writeVarint(buf: number[], n: bigint): void {
  let v = n
  while (v >= 0x80n) {
    buf.push(Number((v & 0x7fn) | 0x80n))
    v >>= 7n
  }
  buf.push(Number(v))
}

function encodePmDirectory(
  entries: {
    tileId: number
    offset: number
    length: number
    runLength: number
  }[]
): Uint8Array {
  const bytes: number[] = []
  writeVarint(bytes, BigInt(entries.length))

  let lastId = 0
  for (const e of entries) {
    writeVarint(bytes, BigInt(e.tileId - lastId))
    lastId = e.tileId
  }
  for (const e of entries) {
    writeVarint(bytes, BigInt(e.runLength))
  }
  for (const e of entries) {
    writeVarint(bytes, BigInt(e.length))
  }
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]!
    if (i > 0 && e.offset === entries[i - 1]!.offset + entries[i - 1]!.length) {
      writeVarint(bytes, 0n)
    } else {
      writeVarint(bytes, BigInt(e.offset + 1))
    }
  }

  return zlib.gzipSync(Uint8Array.from(bytes))
}

function writePmTilesV3(
  tiles: { tileId: number; gzBytes: Uint8Array }[],
  metadataObj: Record<string, unknown>
): Uint8Array {
  const sorted = [...tiles].sort((a, b) => a.tileId - b.tileId)
  const dirEntries: {
    tileId: number
    offset: number
    length: number
    runLength: number
  }[] = []
  let tileCursor = 0
  for (const t of sorted) {
    dirEntries.push({
      tileId: t.tileId,
      offset: tileCursor,
      length: t.gzBytes.length,
      runLength: 1,
    })
    tileCursor += t.gzBytes.length
  }

  const rootDir = encodePmDirectory(dirEntries)
  const metaGz = zlib.gzipSync(Buffer.from(JSON.stringify(metadataObj)))

  const headerSize = 127
  const rootDirOffset = headerSize
  const metadataOffset = rootDirOffset + rootDir.length
  const tileDataOffset = metadataOffset + metaGz.length
  const totalSize = tileDataOffset + tileCursor

  const out = new Uint8Array(totalSize)
  const view = new DataView(out.buffer)

  // Magic "PMTiles" + version 3
  out.set(Buffer.from("PMTiles"), 0)
  out[7] = 3
  view.setBigUint64(8, BigInt(rootDirOffset), true)
  view.setBigUint64(16, BigInt(rootDir.length), true)
  view.setBigUint64(24, BigInt(metadataOffset), true)
  view.setBigUint64(32, BigInt(metaGz.length), true)
  view.setBigUint64(40, 0n, true) // leaf dirs offset
  view.setBigUint64(48, 0n, true) // leaf dirs len
  view.setBigUint64(56, BigInt(tileDataOffset), true)
  view.setBigUint64(64, BigInt(tileCursor), true)
  view.setBigUint64(72, BigInt(sorted.length), true) // addressed tiles
  view.setBigUint64(80, BigInt(sorted.length), true) // tile entries
  view.setBigUint64(88, BigInt(sorted.length), true) // tile contents
  out[96] = 0 // clustered = false
  out[97] = Compression.Gzip
  out[98] = Compression.Gzip
  out[99] = TileType.Mvt
  out[100] = 6 // minZoom
  out[101] = 13 // maxZoom
  // Slovenia bbox: 13.3, 45.4 .. 16.6, 46.9 (1e-7 deg)
  view.setInt32(102, Math.round(13.3 * 1e7), true)
  view.setInt32(106, Math.round(45.4 * 1e7), true)
  view.setInt32(110, Math.round(16.6 * 1e7), true)
  view.setInt32(114, Math.round(46.9 * 1e7), true)
  out[118] = 10 // centerZoom
  view.setInt32(119, Math.round(14.5 * 1e7), true)
  view.setInt32(123, Math.round(46.05 * 1e7), true)

  out.set(rootDir, rootDirOffset)
  out.set(metaGz, metadataOffset)
  let writePtr = tileDataOffset
  for (const t of sorted) {
    out.set(t.gzBytes, writePtr)
    writePtr += t.gzBytes.length
  }

  return out
}

function extractRingsFromGeoJson(geom: {
  type?: string
  coordinates?: unknown
}): [number, number][][] {
  const rings: [number, number][][] = []
  if (geom.type === "Polygon" && Array.isArray(geom.coordinates)) {
    const outer = geom.coordinates[0]
    if (Array.isArray(outer) && outer.length >= 3) {
      rings.push(outer.map((pt: number[]) => [pt[0]!, pt[1]!]))
    }
  } else if (geom.type === "MultiPolygon" && Array.isArray(geom.coordinates)) {
    for (const poly of geom.coordinates as unknown[][]) {
      const outer = poly[0]
      if (Array.isArray(outer) && outer.length >= 3) {
        rings.push((outer as number[][]).map((pt) => [pt[0]!, pt[1]!]))
      }
    }
  }

  return rings
}

async function main() {
  const dbUrl = loadEnvVar("DATABASE_URL_GEO")
  const s3Ep = loadEnvVar("S3_ENDPOINT")
  const s3Key = loadEnvVar("S3_ACCESS_KEY_ID")
  const s3Sec = loadEnvVar("S3_SECRET_ACCESS_KEY")

  const client = new Client({ connectionString: dbUrl })
  await client.connect()

  const sloveniaBorderGeoJson = fs.readFileSync(
    path.join(process.cwd(), "scripts/geo/slovenia-border.geojson"),
    "utf8"
  )

  const features: GeoFeature[] = []
  const queries: { layer: string; sql: string; params?: unknown[] }[] = [
    {
      layer: "drsv_flood",
      sql: `SELECT label_sl AS label, severity_rank AS severity, ST_AsGeoJSON(ST_SimplifyPreserveTopology(ST_Transform(geom, 4326), 0.00005)) AS gj FROM cadastre.drsv_flood`,
    },
    {
      layer: "drsv_vvo",
      sql: `SELECT label_sl AS label, severity_rank AS severity, ST_AsGeoJSON(ST_SimplifyPreserveTopology(ST_Transform(geom, 4326), 0.00005)) AS gj FROM cadastre.drsv_vvo`,
    },
    {
      layer: "geozs_landslide",
      sql: `SELECT label_sl AS label, severity_rank AS severity, ST_AsGeoJSON(ST_SimplifyPreserveTopology(ST_Transform(geom, 4326), 0.00005)) AS gj FROM cadastre.geozs_landslide`,
    },
    {
      layer: "arso_seismic",
      sql: `WITH si_border AS (
              SELECT ST_MakeValid(ST_Transform(ST_SetSRID(ST_GeomFromGeoJSON($1), 4326), 3794)) AS geom
            ),
            banded AS (
              SELECT
                CASE
                  WHEN pga_g < 0.10 THEN 1
                  WHEN pga_g < 0.15 THEN 2
                  WHEN pga_g < 0.20 THEN 3
                  WHEN pga_g < 0.25 THEN 4
                  ELSE 5
                END AS pga_band,
                geom
              FROM cadastre.arso_seismic
            ),
            smoothed AS (
              SELECT
                pga_band,
                ST_MakeValid(
                  ST_ChaikinSmoothing(
                    ST_MakeValid(ST_UnaryUnion(ST_Collect(ST_SnapToGrid(geom, 0.5)))),
                    2,
                    false
                  )
                ) AS geom
              FROM banded
              GROUP BY pga_band
            )
            SELECT
              CASE s.pga_band
                WHEN 1 THEN 'Potresna nevarnost: < 0,10 g'
                WHEN 2 THEN 'Potresna nevarnost: 0,10–0,15 g'
                WHEN 3 THEN 'Potresna nevarnost: 0,15–0,20 g'
                WHEN 4 THEN 'Potresna nevarnost: 0,20–0,25 g'
                ELSE 'Potresna nevarnost: ≥ 0,25 g'
              END AS label,
              s.pga_band AS severity,
              ST_AsGeoJSON(
                ST_SimplifyPreserveTopology(
                  ST_Transform(
                    ST_MakeValid(ST_Intersection(s.geom, b.geom)),
                    4326
                  ),
                  0.0001
                )
              ) AS gj
            FROM smoothed s
            CROSS JOIN si_border b
            WHERE NOT ST_IsEmpty(ST_Intersection(s.geom, b.geom))`,
      params: [sloveniaBorderGeoJson],
    },
    {
      layer: "zces2_road_corridors",
      sql: `SELECT COALESCE(road_name, road_category) AS label, 2 AS severity, ST_AsGeoJSON(ST_SimplifyPreserveTopology(ST_Transform(geom, 4326), 0.00015)) AS gj FROM cadastre.zces2_road_corridors LIMIT 4000`,
    },
  ]

  try {
    for (const q of queries) {
      const res = await client.query<{
        label: string
        severity: number
        gj: string
      }>(q.sql, q.params)
      let layerCount = 0
      for (const row of res.rows) {
        if (row.gj) {
          const parsed = JSON.parse(row.gj) as {
            type?: string
            coordinates?: unknown
          }
          const rings = extractRingsFromGeoJson(parsed)
          if (rings.length > 0) {
            let minX = Infinity
            let minY = Infinity
            let maxX = -Infinity
            let maxY = -Infinity
            for (const ring of rings) {
              for (const [x, y] of ring) {
                if (x < minX) minX = x
                if (y < minY) minY = y
                if (x > maxX) maxX = x
                if (y > maxY) maxY = y
              }
            }
            features.push({
              layer: q.layer,
              label: row.label,
              severity: Number(row.severity) || 2,
              rings,
              bbox: [minX, minY, maxX, maxY],
            })
            layerCount++
          }
        }
      }
      console.info(
        `[S62b] Layer ${q.layer}: ${String(layerCount)} features queued.`
      )
    }
  } finally {
    await client.end()
  }

  console.info(
    `[S62b] Exported ${String(features.length)} features for hazards.pmtiles.`
  )

  const tileBuckets = new Map<
    string,
    { z: number; x: number; y: number; layers: Map<string, GeoFeature[]> }
  >()
  for (let z = 6; z <= 13; z++) {
    for (const f of features) {
      const minTx = lonToTileX(f.bbox[0], z)
      const maxTx = lonToTileX(f.bbox[2], z)
      const minTy = latToTileY(f.bbox[3], z)
      const maxTy = latToTileY(f.bbox[1], z)
      for (let tx = minTx; tx <= maxTx; tx++) {
        for (let ty = minTy; ty <= maxTy; ty++) {
          const key = `${String(z)}/${String(tx)}/${String(ty)}`
          let b = tileBuckets.get(key)
          if (!b) {
            b = { z, x: tx, y: ty, layers: new Map() }
            tileBuckets.set(key, b)
          }
          const arr = b.layers.get(f.layer) ?? []
          arr.push(f)
          b.layers.set(f.layer, arr)
        }
      }
    }
  }

  const encodedTiles: { tileId: number; gzBytes: Uint8Array }[] = []
  for (const b of tileBuckets.values()) {
    const mvt = encodeMvtLayers(b.layers, b.z, b.x, b.y)
    if (mvt.length === 0) continue
    encodedTiles.push({
      tileId: zxyToTileId(b.z, b.x, b.y),
      gzBytes: zlib.gzipSync(mvt),
    })
  }

  const metadata = {
    name: "geopodatki_hazards",
    format: "pbf",
    vector_layers: [
      { id: "drsv_flood", fields: { label: "String", severity: "Number" } },
      { id: "drsv_vvo", fields: { label: "String", severity: "Number" } },
      {
        id: "geozs_landslide",
        fields: { label: "String", severity: "Number" },
      },
      { id: "arso_seismic", fields: { label: "String", severity: "Number" } },
      {
        id: "zces2_road_corridors",
        fields: { label: "String", severity: "Number" },
      },
    ],
  }
  const archive = writePmTilesV3(encodedTiles, metadata)

  // Validate with pmtiles reader
  const bufSource = {
    getKey: () => "hazards.pmtiles",
    getBytes: async (offset: number, length: number) => ({
      data: archive.slice(offset, offset + length).buffer,
    }),
  }
  const reader = new PMTiles(bufSource)
  const hdr = await reader.getHeader()
  console.info(
    `[S62b] Built hazards.pmtiles: ${String(archive.byteLength)} bytes, ${String(encodedTiles.length)} tiles, minZoom=${String(hdr.minZoom)}, maxZoom=${String(hdr.maxZoom)}`
  )

  const s3 = new S3Client({
    endpoint: s3Ep,
    region: "us-east-1",
    forcePathStyle: true,
    credentials: { accessKeyId: s3Key, secretAccessKey: s3Sec },
  })
  await s3.send(
    new PutObjectCommand({
      Bucket: "geopodatki-tiles",
      Key: "hazards.pmtiles",
      Body: archive,
      ContentType: "application/octet-stream",
    })
  )
  console.info(
    "[S62b] Uploaded s3://geopodatki-tiles/hazards.pmtiles successfully."
  )
}

await main()
