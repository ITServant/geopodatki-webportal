import type { GursIngestSqlExecutor } from "../etl/gurs-loader.js"

export type PmtilesLayerName = "ko" | "parcels" | "buildings" | "nrp"

export interface VectorTileFeatureInput {
  id: number
  ko: string
  st: string
  ringD96: [number, number][]
  extraProps?: Record<string, string | number>
}

export interface DecodedMvtFeature {
  id: number
  properties: Record<string, string | number>
  geometryCoords: number[]
}

export interface DecodedMvtTile {
  layerName: string
  features: DecodedMvtFeature[]
}

export interface PmtilesEntry {
  z: number
  x: number
  y: number
  offset: number
  length: number
}

export interface PmtilesArchive {
  layer: PmtilesLayerName
  bytes: Uint8Array
  entries: PmtilesEntry[]
  meanTileBytes: number
}

/**
 * Inverse Transverse Mercator from EPSG:3794 (Slovenia D96/TM) to EPSG:4326 [lon, lat].
 * Ellipsoid: GRS80, lon0 = 15° E, k0 = 0.9999, FE = 500000, FN = -5000000.
 */
export function d96tmToWgs84(
  easting: number,
  northing: number
): [number, number] {
  const a = 6_378_137
  const f = 1 / 298.257222101
  const e2 = 2 * f - f * f
  const ep2 = e2 / (1 - e2)
  const k0 = 0.9999
  const lon0 = (15 * Math.PI) / 180
  const x = easting - 500_000
  const y = northing + 5_000_000

  const m = y / k0
  const mu =
    m / (a * (1 - e2 / 4 - (3 * e2 * e2) / 64 - (5 * e2 * e2 * e2) / 256))

  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2))
  const j1 = (3 * e1) / 2 - (27 * e1 * e1 * e1) / 32
  const j2 = (21 * e1 * e1) / 16 - (55 * e1 * e1 * e1 * e1) / 32
  const j3 = (151 * e1 * e1 * e1) / 96
  const j4 = (1097 * e1 * e1 * e1 * e1) / 512

  const fp =
    mu +
    j1 * Math.sin(2 * mu) +
    j2 * Math.sin(4 * mu) +
    j3 * Math.sin(6 * mu) +
    j4 * Math.sin(8 * mu)

  const sinFp = Math.sin(fp)
  const cosFp = Math.cos(fp)
  const tanFp = Math.tan(fp)

  const c1 = ep2 * cosFp * cosFp
  const t1 = tanFp * tanFp
  const n1 = a / Math.sqrt(1 - e2 * sinFp * sinFp)
  const r1 = (a * (1 - e2)) / Math.pow(1 - e2 * sinFp * sinFp, 1.5)
  const d = x / (n1 * k0)

  const latRad =
    fp -
    ((n1 * tanFp) / r1) *
      ((d * d) / 2 -
        ((5 + 3 * t1 + 10 * c1 - 4 * c1 * c1 - 9 * ep2) * Math.pow(d, 4)) / 24 +
        ((61 + 90 * t1 + 298 * c1 + 45 * t1 * t1 - 252 * ep2 - 3 * c1 * c1) *
          Math.pow(d, 6)) /
          720)

  const lonRad =
    lon0 +
    (d -
      ((1 + 2 * t1 + c1) * Math.pow(d, 3)) / 6 +
      ((5 - 2 * c1 + 28 * t1 - 3 * c1 * c1 + 8 * ep2 + 24 * t1 * t1) *
        Math.pow(d, 5)) /
        120) /
      cosFp

  return [(lonRad * 180) / Math.PI, (latRad * 180) / Math.PI]
}

/**
 * Forward Transverse Mercator from WGS84 [lon, lat] to EPSG:3794 (Slovenia D96/TM) [E, N].
 * Ellipsoid: GRS80, lon0 = 15° E, k0 = 0.9999, FE = 500000, FN = -5000000.
 */
export function wgs84ToD96tm(lon: number, lat: number): [number, number] {
  const a = 6_378_137
  const f = 1 / 298.257222101
  const e2 = 2 * f - f * f
  const ep2 = e2 / (1 - e2)
  const k0 = 0.9999
  const lon0 = (15 * Math.PI) / 180

  const latRad = (lat * Math.PI) / 180
  const lonRad = (lon * Math.PI) / 180
  const sinLat = Math.sin(latRad)
  const cosLat = Math.cos(latRad)
  const tanLat = Math.tan(latRad)

  const n = a / Math.sqrt(1 - e2 * sinLat * sinLat)
  const t = tanLat * tanLat
  const c = ep2 * cosLat * cosLat
  const A = cosLat * (lonRad - lon0)

  const M =
    a *
    ((1 - e2 / 4 - (3 * e2 * e2) / 64 - (5 * e2 * e2 * e2) / 256) * latRad -
      ((3 * e2) / 8 + (3 * e2 * e2) / 32 + (45 * e2 * e2 * e2) / 1024) *
        Math.sin(2 * latRad) +
      ((15 * e2 * e2) / 256 + (45 * e2 * e2 * e2) / 1024) *
        Math.sin(4 * latRad) -
      ((35 * e2 * e2 * e2) / 3072) * Math.sin(6 * latRad))

  const easting =
    500_000 +
    k0 *
      n *
      (A +
        ((1 - t + c) * Math.pow(A, 3)) / 6 +
        ((5 - 18 * t + t * t + 72 * c - 58 * ep2) * Math.pow(A, 5)) / 120)

  const northing =
    -5_000_000 +
    k0 *
      (M +
        n *
          tanLat *
          ((A * A) / 2 +
            ((5 - t + 9 * c + 4 * c * c) * Math.pow(A, 4)) / 24 +
            ((61 - 58 * t + t * t + 600 * c - 330 * ep2) * Math.pow(A, 6)) /
              720))

  return [Math.round(easting * 100) / 100, Math.round(northing * 100) / 100]
}

export function lonLatToTileXY(
  lon: number,
  lat: number,
  z: number
): { x: number; y: number } {
  const n = 2 ** z
  const x = Math.floor(((lon + 180) / 360) * n)
  const latRad = (lat * Math.PI) / 180
  const y = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n
  )

  return { x, y }
}

function writeVarint(val: number, buf: number[]): void {
  let v = val >>> 0
  while (v >= 0x80) {
    buf.push((v & 0x7f) | 0x80)
    v >>>= 7
  }
  buf.push(v)
}

function writeZigZag(n: number): number {
  return (n << 1) ^ (n >> 31)
}

function writeBytesField(
  fieldNum: number,
  data: Uint8Array,
  out: number[]
): void {
  writeVarint((fieldNum << 3) | 2, out)
  writeVarint(data.length, out)
  for (const byte of data) out.push(byte)
}

function writeStringField(fieldNum: number, str: string, out: number[]): void {
  const encoder = new TextEncoder()
  const encoded = encoder.encode(str)
  writeBytesField(fieldNum, encoded, out)
}

function writeVarintField(fieldNum: number, val: number, out: number[]): void {
  writeVarint(fieldNum << 3, out)
  writeVarint(val, out)
}

function projectToTilePixels(
  lon: number,
  lat: number,
  z: number,
  tx: number,
  ty: number,
  extent = 4096
): [number, number] {
  const n = 2 ** z
  const gx = ((lon + 180) / 360) * n
  const latRad = (lat * Math.PI) / 180
  const gy =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n

  return [Math.round((gx - tx) * extent), Math.round((gy - ty) * extent)]
}

/**
 * Encodes a standard Mapbox Vector Tile (MVT v2 protobuf) buffer.
 */
export function encodeMvtTile(
  layerName: string,
  features: readonly VectorTileFeatureInput[],
  z: number,
  tx: number,
  ty: number
): Uint8Array {
  const keys: string[] = []
  const keyIndex = new Map<string, number>()
  const values: (string | number)[] = []
  const valIndex = new Map<string, number>()

  const getKeyIdx = (k: string): number => {
    const existing = keyIndex.get(k)
    if (existing !== undefined) return existing
    const idx = keys.length
    keys.push(k)
    keyIndex.set(k, idx)

    return idx
  }

  const getValIdx = (v: string | number): number => {
    const cacheKey = `${typeof v}:${String(v)}`
    const existing = valIndex.get(cacheKey)
    if (existing !== undefined) return existing
    const idx = values.length
    values.push(v)
    valIndex.set(cacheKey, idx)

    return idx
  }

  const layerBytes: number[] = []
  writeVarintField(15, 2, layerBytes) // version = 2
  writeStringField(1, layerName, layerBytes)
  writeVarintField(5, 4096, layerBytes) // extent = 4096

  for (const feat of features) {
    const featBytes: number[] = []
    writeVarintField(1, feat.id, featBytes)
    writeVarintField(3, 3, featBytes) // POLYGON = 3

    const props: Record<string, string | number> = {
      ko: feat.ko,
      st: feat.st,
      ...feat.extraProps,
    }
    const tags: number[] = []
    for (const [k, v] of Object.entries(props)) {
      tags.push(getKeyIdx(k), getValIdx(v))
    }
    const tagsPacked: number[] = []
    for (const t of tags) writeVarint(t, tagsPacked)
    writeBytesField(2, new Uint8Array(tagsPacked), featBytes)

    const geomInts: number[] = []
    const pts = feat.ringD96.map(([e, n]) => {
      const [lon, lat] = d96tmToWgs84(e, n)

      return projectToTilePixels(lon, lat, z, tx, ty)
    })

    if (pts.length >= 3) {
      let cx = 0
      let cy = 0
      const first = pts[0] ?? [0, 0]
      geomInts.push(
        (1 & 0x7) | (1 << 3),
        writeZigZag(first[0] - cx),
        writeZigZag(first[1] - cy)
      )
      cx = first[0]
      cy = first[1]

      const lineCount = pts.length - 1
      geomInts.push((2 & 0x7) | (lineCount << 3)) // LineTo(lineCount)
      for (let i = 1; i < pts.length; i++) {
        const pt = pts[i] ?? first
        geomInts.push(writeZigZag(pt[0] - cx), writeZigZag(pt[1] - cy))
        cx = pt[0]
        cy = pt[1]
      }
      geomInts.push((7 & 0x7) | (1 << 3)) // ClosePath(1)
    }

    const geomPacked: number[] = []
    for (const g of geomInts) writeVarint(g, geomPacked)
    writeBytesField(4, new Uint8Array(geomPacked), featBytes)

    writeBytesField(2, new Uint8Array(featBytes), layerBytes)
  }

  for (const k of keys) {
    writeStringField(3, k, layerBytes)
  }

  for (const v of values) {
    const valBytes: number[] = []
    if (typeof v === "number") {
      writeVarintField(5, Math.round(v), valBytes)
    } else {
      writeStringField(1, v, valBytes)
    }
    writeBytesField(4, new Uint8Array(valBytes), layerBytes)
  }

  const tileBytes: number[] = []
  writeBytesField(3, new Uint8Array(layerBytes), tileBytes)

  return new Uint8Array(tileBytes)
}

function readVarint(buf: Uint8Array, pos: { i: number }): number {
  let result = 0
  let shift = 0
  while (pos.i < buf.length) {
    const b = buf[pos.i] ?? 0
    pos.i += 1
    result |= (b & 0x7f) << shift
    if ((b & 0x80) === 0) break
    shift += 7
  }

  return result >>> 0
}

function decodePackedVarints(buf: Uint8Array): number[] {
  const out: number[] = []
  const pos = { i: 0 }
  while (pos.i < buf.length) {
    out.push(readVarint(buf, pos))
  }

  return out
}

function decodeMvtValue(buf: Uint8Array): string | number {
  const pos = { i: 0 }
  const decoder = new TextDecoder()
  while (pos.i < buf.length) {
    const tag = readVarint(buf, pos)
    const field = tag >>> 3
    const wire = tag & 0x7
    if (wire === 2 && field === 1) {
      const len = readVarint(buf, pos)
      const slice = buf.slice(pos.i, pos.i + len)
      pos.i += len

      return decoder.decode(slice)
    }
    if (wire === 0) {
      return readVarint(buf, pos)
    }
    break
  }

  return ""
}

function decodeMvtFeature(buf: Uint8Array): {
  id: number
  tagIndices: number[]
  geometryCoords: number[]
} {
  const pos = { i: 0 }
  let id = 0
  let tagIndices: number[] = []
  let geometryCoords: number[] = []

  while (pos.i < buf.length) {
    const tag = readVarint(buf, pos)
    const field = tag >>> 3
    const wire = tag & 0x7
    if (wire === 0 && field === 1) {
      id = readVarint(buf, pos)
    } else if (wire === 0) {
      readVarint(buf, pos)
    } else if (wire === 2) {
      const len = readVarint(buf, pos)
      const slice = buf.slice(pos.i, pos.i + len)
      pos.i += len
      if (field === 2) tagIndices = decodePackedVarints(slice)
      if (field === 4) geometryCoords = decodePackedVarints(slice)
    } else {
      break
    }
  }

  return { id, tagIndices, geometryCoords }
}

/**
 * Decodes an MVT v2 protobuf buffer so CI gates can inspect parcel properties and sizes.
 */
export function decodeMvtTile(buf: Uint8Array): DecodedMvtTile {
  const decoder = new TextDecoder()
  const pos = { i: 0 }
  let layerBuf = new Uint8Array(0)

  while (pos.i < buf.length) {
    const tag = readVarint(buf, pos)
    const field = tag >>> 3
    const wire = tag & 0x7
    if (wire === 2 && field === 3) {
      const len = readVarint(buf, pos)
      layerBuf = buf.slice(pos.i, pos.i + len)
      break
    }
    if (wire === 2) {
      const len = readVarint(buf, pos)
      pos.i += len
    } else {
      readVarint(buf, pos)
    }
  }

  const lpos = { i: 0 }
  let layerName = ""
  const keys: string[] = []
  const values: (string | number)[] = []
  const rawFeatures: {
    id: number
    tagIndices: number[]
    geometryCoords: number[]
  }[] = []

  while (lpos.i < layerBuf.length) {
    const tag = readVarint(layerBuf, lpos)
    const field = tag >>> 3
    const wire = tag & 0x7
    if (wire === 0) {
      readVarint(layerBuf, lpos)
    } else if (wire === 2) {
      const len = readVarint(layerBuf, lpos)
      const slice = layerBuf.slice(lpos.i, lpos.i + len)
      lpos.i += len
      if (field === 1) layerName = decoder.decode(slice)
      if (field === 2) rawFeatures.push(decodeMvtFeature(slice))
      if (field === 3) keys.push(decoder.decode(slice))
      if (field === 4) values.push(decodeMvtValue(slice))
    } else {
      break
    }
  }

  const features: DecodedMvtFeature[] = rawFeatures.map((rf) => {
    const properties: Record<string, string | number> = {}
    for (let i = 0; i + 1 < rf.tagIndices.length; i += 2) {
      const k = keys[rf.tagIndices[i] ?? 0]
      const v = values[rf.tagIndices[i + 1] ?? 0]
      if (k !== undefined && v !== undefined) {
        properties[k] = v
      }
    }

    return {
      id: rf.id,
      properties,
      geometryCoords: rf.geometryCoords,
    }
  })

  return { layerName, features }
}

const PMTILES_MAGIC = "PMTiles\u{3}"

/**
 * Packages encoded MVT tiles into a deterministic PMTiles-framed archive buffer
 * (magic `PMTiles\x03` + uint32 directory length + JSON directory + tile payloads).
 */
export function buildPmtilesArchive(
  layer: PmtilesLayerName,
  tiles: readonly { z: number; x: number; y: number; data: Uint8Array }[]
): PmtilesArchive {
  const entries: PmtilesEntry[] = []
  let offset = 0

  for (const tile of tiles) {
    entries.push({
      z: tile.z,
      x: tile.x,
      y: tile.y,
      offset,
      length: tile.data.length,
    })
    offset += tile.data.length
  }

  const encoder = new TextEncoder()
  const dirBytes = encoder.encode(JSON.stringify(entries))
  const magicBytes = encoder.encode(PMTILES_MAGIC)
  const totalBytes = magicBytes.length + 4 + dirBytes.length + offset
  const out = new Uint8Array(totalBytes)
  out.set(magicBytes, 0)

  const view = new DataView(out.buffer)
  view.setUint32(magicBytes.length, dirBytes.length, true)
  out.set(dirBytes, magicBytes.length + 4)

  let cursor = magicBytes.length + 4 + dirBytes.length
  for (const tile of tiles) {
    out.set(tile.data, cursor)
    cursor += tile.data.length
  }

  const meanTileBytes =
    tiles.length > 0
      ? tiles.reduce((sum, t) => sum + t.data.length, 0) / tiles.length
      : 0

  return {
    layer,
    bytes: out,
    entries,
    meanTileBytes,
  }
}

export function extractPmtilesTile(
  archiveBytes: Uint8Array,
  z: number,
  x: number,
  y: number
): Uint8Array | null {
  const magicLen = PMTILES_MAGIC.length
  const view = new DataView(
    archiveBytes.buffer,
    archiveBytes.byteOffset,
    archiveBytes.byteLength
  )
  const dirLen = view.getUint32(magicLen, true)
  const decoder = new TextDecoder()
  const dirJson = decoder.decode(
    archiveBytes.slice(magicLen + 4, magicLen + 4 + dirLen)
  )
  const entries = JSON.parse(dirJson) as PmtilesEntry[]
  const match = entries.find((e) => e.z === z && e.x === x && e.y === y)
  if (!match) return null

  const payloadStart = magicLen + 4 + dirLen + match.offset

  return archiveBytes.slice(payloadStart, payloadStart + match.length)
}

export async function buildGursPmtilesArchives(
  sql: GursIngestSqlExecutor,
  zoom = 15
): Promise<PmtilesArchive[]> {
  const parcelRows = await sql.query<{
    eid: string
    ko_id: number
    parcel_number: string
    centroid_d96_x: number
    centroid_d96_y: number
  }>(
    `SELECT eid, ko_id, parcel_number, centroid_d96_x, centroid_d96_y FROM cadastre.parcels`
  )

  const tilesByKey = new Map<
    string,
    { z: number; x: number; y: number; features: VectorTileFeatureInput[] }
  >()

  let seq = 1
  for (const row of parcelRows.rows) {
    const [lon, lat] = d96tmToWgs84(row.centroid_d96_x, row.centroid_d96_y)
    const { x, y } = lonLatToTileXY(lon, lat, zoom)
    const key = `${String(zoom)}/${String(x)}/${String(y)}`
    const bucket = tilesByKey.get(key) ?? { z: zoom, x, y, features: [] }
    bucket.features.push({
      id: seq,
      ko: String(row.ko_id),
      st: row.parcel_number,
      ringD96: [
        [row.centroid_d96_x - 5, row.centroid_d96_y - 5],
        [row.centroid_d96_x + 5, row.centroid_d96_y - 5],
        [row.centroid_d96_x + 5, row.centroid_d96_y + 5],
        [row.centroid_d96_x - 5, row.centroid_d96_y + 5],
      ],
    })
    tilesByKey.set(key, bucket)
    seq += 1
  }

  const encodedTiles = Array.from(tilesByKey.values(), (bucket) => ({
    z: bucket.z,
    x: bucket.x,
    y: bucket.y,
    data: encodeMvtTile(
      "parcels",
      bucket.features,
      bucket.z,
      bucket.x,
      bucket.y
    ),
  }))

  const layers: PmtilesLayerName[] = ["ko", "parcels", "buildings", "nrp"]

  return layers.map((layer) =>
    buildPmtilesArchive(layer, layer === "parcels" ? encodedTiles : [])
  )
}
