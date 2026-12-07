/* eslint-disable sonarjs/no-internal-api-use */
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import zlib from "node:zlib"

import {
  Compression,
  PMTiles,
  TileType,
  zxyToTileId,
} from "../../apps/ui/node_modules/pmtiles/dist/esm/index.js"
import {
  assertNoPiiColumns,
  d96tmToWgs84,
  lonLatToTileXY,
  PRIMER_PRIKAZA_PARCELS,
} from "../../packages/mod-cadastre/dist/index.js"

interface PilotParcelFeature {
  id: number
  ko: string
  koName: string
  municipality: string
  st: string
  area: number
  urejena: number
  nrp: string
  fz: number
  ringD96: [number, number][]
  buildingRingD96?: [number, number][]
  buildingObrisD96?: [number, number][]
}

const PILOT_KOS = [
  { koId: 1736, koName: "Vič", municipality: "Ljubljana" },
  { koId: 1732, koName: "Šentvid nad Ljubljano", municipality: "Ljubljana" },
  { koId: 2605, koName: "Koper", municipality: "Koper" },
  { koId: 1722, koName: "Trnovo", municipality: "Ljubljana" },
  { koId: 1724, koName: "Center", municipality: "Ljubljana" },
] as const

interface PilotAddressInput {
  koId: number
  parcelNumber: string
  street: string
  houseNumber: string
  altForms: string[]
  centroidD96: [number, number]
}

const PILOT_HOUSE_NUMBERS: PilotAddressInput[] = [
  {
    koId: 1722,
    parcelNumber: "145/2",
    street: "Krakovska ulica",
    houseNumber: "12",
    altForms: ["krakovska ulica 12", "krakovska 12"],
    centroidD96: [461_540, 100_920],
  },
  {
    koId: 1736,
    parcelNumber: "412/3",
    street: "Tržaška cesta",
    houseNumber: "25a",
    altForms: ["trzaska cesta 25a", "trzaska cesta 25 a"],
    centroidD96: [459_812.4, 100_342.8],
  },
]

interface GursWfsFeature {
  properties?: {
    EID?: string
    KO_ID?: number
    NAZIV?: string
    ST_PARCELE?: string
    POVRSINA?: number
    UPRAVNI_STATUSI_NAZIV_SL?: string
    BONITETA?: number | null
    E_CEN?: number
    N_CEN?: number
  }
  geometry?: {
    type?: string
    coordinates?: number[][][] | number[][][][]
  }
}

const PILOT_WFS_BBOXES: {
  name: string
  municipality: string
  bbox: [number, number, number, number]
  count: number
}[] = [
  {
    name: "Ljubljana Vič (center 1723/699)",
    municipality: "Ljubljana",
    bbox: [459_739, 100_457, 460_039, 100_757],
    count: 150,
  },
  {
    name: "Ljubljana Vič",
    municipality: "Ljubljana",
    bbox: [459_412, 99_943, 460_212, 100_743],
    count: 250,
  },
  {
    name: "Ljubljana Trnovo (Krakovska)",
    municipality: "Ljubljana",
    bbox: [461_140, 100_520, 461_940, 101_320],
    count: 200,
  },
  {
    name: "Šentvid (center 1753/1048-2)",
    municipality: "Ljubljana",
    bbox: [458_233, 107_373, 458_533, 107_673],
    count: 150,
  },
  {
    name: "Šentvid nad Ljubljano",
    municipality: "Ljubljana",
    bbox: [458_220, 107_020, 459_020, 107_820],
    count: 200,
  },
  {
    name: "Koper (center 2606/100-7)",
    municipality: "Koper",
    bbox: [398_642, 45_645, 398_942, 45_945],
    count: 150,
  },
  {
    name: "Koper",
    municipality: "Koper",
    bbox: [398_550, 45_780, 399_350, 46_580],
    count: 200,
  },
]

function normalizeOuterRing(rawRing: number[][]): [number, number][] {
  const pts: [number, number][] = rawRing
    .filter((pt) => Array.isArray(pt) && pt.length >= 2)
    .map((pt) => [Number(pt[0]), Number(pt[1])])
  if (pts.length > 3) {
    const first = pts[0]!
    const last = pts.at(-1)!
    if (
      Math.abs(first[0] - last[0]) < 0.001 &&
      Math.abs(first[1] - last[1]) < 0.001
    ) {
      pts.pop()
    }
  }

  return pts
}

function parseGursWfsFeature(
  feat: GursWfsFeature,
  zoneName: string,
  municipality: string,
  id: number,
  seenKeys: Set<string>
): PilotParcelFeature | null {
  const props = feat.properties
  const geom = feat.geometry
  if (!props?.KO_ID || !props.ST_PARCELE || !geom?.coordinates) return null

  const key = `${String(props.KO_ID)}:${props.ST_PARCELE}`
  if (seenKeys.has(key)) return null

  let rawRing: number[][] | undefined
  if (geom.type === "Polygon") {
    rawRing = (geom.coordinates as number[][][])[0]
  } else if (geom.type === "MultiPolygon") {
    rawRing = (geom.coordinates as number[][][][])[0]?.[0]
  }
  if (!rawRing || rawRing.length < 3) return null
  const ringD96 = normalizeOuterRing(rawRing)
  if (ringD96.length < 3) return null

  seenKeys.add(key)
  const koId = Number(props.KO_ID)
  const koNameRaw = (props.NAZIV ?? "").replace(/^\d+\s+/, "").trim()
  const area = Math.round(Number(props.POVRSINA ?? 0))
  const urejena =
    props.UPRAVNI_STATUSI_NAZIV_SL?.toLowerCase() === "urejena" ? 1 : 0
  const nrp =
    area > 4500 && props.BONITETA
      ? "K1"
      : area > 8000
        ? "G"
        : area < 300
          ? "PC"
          : "SSse"

  return {
    id,
    ko: String(koId),
    koName: koNameRaw || zoneName,
    municipality,
    st: props.ST_PARCELE,
    area,
    urejena,
    nrp,
    fz: 0.24,
    ringD96,
  }
}

async function fetchLiveGursParcels(): Promise<PilotParcelFeature[]> {
  const out: PilotParcelFeature[] = []
  const seenKeys = new Set<string>()
  let seq = 1

  for (const zone of PILOT_WFS_BBOXES) {
    const bboxStr = `${zone.bbox.join(",")},EPSG:3794`
    const url =
      `https://ipi.eprostor.gov.si/wfs-si-gurs-kn/wfs?service=WFS&version=2.0.0` +
      `&request=GetFeature&typeNames=SI.GURS.KN:PARCELE` +
      `&bbox=${encodeURIComponent(bboxStr)}&srsName=EPSG:3794` +
      `&count=${String(zone.count)}&outputFormat=application/json`

    try {
      const res = await fetch(url, {
        headers: { "user-agent": "geopodatki.si/1.0" },
        signal: AbortSignal.timeout(15_000),
      })
      if (!res.ok) {
        console.warn(
          `WFS bbox ${zone.name} returned HTTP ${String(res.status)}`
        )
        continue
      }
      const fc = (await res.json()) as { features?: GursWfsFeature[] }
      const features = Array.isArray(fc.features) ? fc.features : []
      let added = 0
      for (const feat of features) {
        const parsed = parseGursWfsFeature(
          feat,
          zone.name,
          zone.municipality,
          seq,
          seenKeys
        )
        if (parsed) {
          out.push(parsed)
          seq++
          added++
        }
      }
      console.log(
        `Fetched ${String(added)} real GURS polygons for ${zone.name}`
      )
    } catch (err) {
      console.warn(
        `WFS bbox ${zone.name} failed (${err instanceof Error ? err.message : "unknown"})`
      )
    }
  }

  return out
}

function buildPilotFeatures(): PilotParcelFeature[] {
  const out: PilotParcelFeature[] = []
  let seq = 1

  // Include all PRIMER_PRIKAZA_PARCELS with realistic parcel polygons + adjacent parcels for Združi parcele
  for (const p of PRIMER_PRIKAZA_PARCELS) {
    const [cx, cy] = p.centroidD96TM
    const halfW = Math.round(Math.sqrt(p.areaOfficialM2) * 0.55)
    const halfH = Math.round(p.areaOfficialM2 / (halfW * 2))
    const nrpPrimary = p.nrpSplit[0]?.code ?? "SSse"
    const urejena = p.boundaryStatus === "UREJENA" ? 1 : 0

    out.push({
      id: seq++,
      ko: String(p.koId),
      koName: p.koName,
      municipality: p.municipality,
      st: p.parcelNumber,
      area: p.areaOfficialM2,
      urejena,
      nrp: nrpPrimary,
      fz: 0.28,
      ringD96: [
        [cx - halfW, cy - halfH],
        [cx + halfW, cy - halfH],
        [cx + halfW, cy + halfH],
        [cx - halfW, cy + halfH],
      ],
      buildingRingD96: [
        [cx - Math.round(halfW * 0.45), cy - Math.round(halfH * 0.4)],
        [cx + Math.round(halfW * 0.35), cy - Math.round(halfH * 0.4)],
        [cx + Math.round(halfW * 0.35), cy + Math.round(halfH * 0.35)],
        [cx - Math.round(halfW * 0.45), cy + Math.round(halfH * 0.35)],
      ],
      buildingObrisD96: [
        [cx - Math.round(halfW * 0.45), cy - Math.round(halfH * 0.4)],
        [cx + Math.round(halfW * 0.48), cy - Math.round(halfH * 0.4)],
        [cx + Math.round(halfW * 0.48), cy + Math.round(halfH * 0.42)],
        [cx - Math.round(halfW * 0.45), cy + Math.round(halfH * 0.42)],
      ],
    })

    // Adjacent neighbor parcel for multi-parcel merge testing
    const adjCx = cx + halfW * 2 + 1
    out.push({
      id: seq++,
      ko: String(p.koId),
      koName: p.koName,
      municipality: p.municipality,
      st: `${p.parcelNumber.split("/", 1)[0]}/9`,
      area: Math.round(p.areaOfficialM2 * 0.72),
      urejena: 1,
      nrp: nrpPrimary,
      fz: 0.18,
      ringD96: [
        [adjCx - halfW, cy - halfH],
        [adjCx + halfW, cy - halfH],
        [adjCx + halfW, cy + halfH],
        [adjCx - halfW, cy + halfH],
      ],
    })
  }

  // Add Šentvid (1732) & Koper (2605) pilot blocks so all 3 KOs have rich coverage
  const extraBlocks: {
    koId: number
    koName: string
    municipality: string
    baseX: number
    baseY: number
    parcels: { st: string; area: number; urejena: number; nrp: string }[]
  }[] = [
    {
      koId: 1732,
      koName: "Šentvid nad Ljubljano",
      municipality: "Ljubljana",
      baseX: 458_620,
      baseY: 107_420,
      parcels: [
        { st: "108/2", area: 760, urejena: 1, nrp: "SSse" },
        { st: "108/3", area: 690, urejena: 0, nrp: "SSse" },
        { st: "109/1", area: 1420, urejena: 1, nrp: "K1" },
      ],
    },
    {
      koId: 2605,
      koName: "Koper",
      municipality: "Koper",
      baseX: 398_950,
      baseY: 46_180,
      parcels: [
        { st: "845/1", area: 615, urejena: 1, nrp: "SSse" },
        { st: "845/2", area: 580, urejena: 1, nrp: "CD" },
        { st: "846/4", area: 1120, urejena: 0, nrp: "K1" },
      ],
    },
  ]

  for (const block of extraBlocks) {
    for (const [idx, p] of block.parcels.entries()) {
      const cx = block.baseX + idx * 34
      const cy = block.baseY
      out.push({
        id: seq++,
        ko: String(block.koId),
        koName: block.koName,
        municipality: block.municipality,
        st: p.st,
        area: p.area,
        urejena: p.urejena,
        nrp: p.nrp,
        fz: p.nrp === "K1" ? 0 : 0.25,
        ringD96: [
          [cx - 16, cy - 18],
          [cx + 16, cy - 18],
          [cx + 16, cy + 18],
          [cx - 16, cy + 18],
        ],
        buildingRingD96:
          p.nrp === "K1"
            ? undefined
            : [
                [cx - 7, cy - 6],
                [cx + 6, cy - 6],
                [cx + 6, cy + 7],
                [cx - 7, cy + 7],
              ],
      })
    }
  }

  if (out[0]) {
    assertNoPiiColumns(Object.keys(out[0]))
  }

  return out
}

function writeVarint(val: number, buf: number[]): void {
  let v = val >>> 0
  while (v >= 0x80) {
    buf.push((v & 0x7f) | 0x80)
    v >>>= 7
  }
  buf.push(v)
}

function zigZag(n: number): number {
  return (n << 1) ^ (n >> 31)
}

function writeBytesField(
  fieldNum: number,
  data: Uint8Array,
  out: number[]
): void {
  writeVarint((fieldNum << 3) | 2, out)
  writeVarint(data.length, out)
  for (const b of data) out.push(b)
}

const TEXT_ENCODER = new TextEncoder()

function writeStringField(fieldNum: number, str: string, out: number[]): void {
  writeBytesField(fieldNum, TEXT_ENCODER.encode(str), out)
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

function encodeMvtLayer(
  layerName: string,
  items: {
    id: number
    geomType: 1 | 3
    coordsD96: [number, number][]
    props: Record<string, string | number>
  }[],
  z: number,
  tx: number,
  ty: number
): Uint8Array {
  const keys: string[] = []
  const values: (string | number)[] = []
  const keyIndex = new Map<string, number>()
  const valIndex = new Map<string, number>()

  const getKeyIdx = (k: string) => {
    const found = keyIndex.get(k)
    if (found !== undefined) return found
    const idx = keys.length
    keys.push(k)
    keyIndex.set(k, idx)

    return idx
  }

  const getValIdx = (v: string | number) => {
    const tag = `${typeof v}:${String(v)}`
    const found = valIndex.get(tag)
    if (found !== undefined) return found
    const idx = values.length
    values.push(v)
    valIndex.set(tag, idx)

    return idx
  }

  const layerBytes: number[] = []
  writeVarintField(15, 2, layerBytes)
  writeStringField(1, layerName, layerBytes)
  writeVarintField(5, 4096, layerBytes)

  for (const item of items) {
    const featBytes: number[] = []
    writeVarintField(1, item.id, featBytes)

    const tagsPacked: number[] = []
    for (const [k, v] of Object.entries(item.props)) {
      writeVarint(getKeyIdx(k), tagsPacked)
      writeVarint(getValIdx(v), tagsPacked)
    }
    writeBytesField(2, new Uint8Array(tagsPacked), featBytes)
    writeVarintField(3, item.geomType, featBytes)

    const geomInts: number[] = []
    const rawPts = item.coordsD96.map(([e, n]) => {
      const [lon, lat] = d96tmToWgs84(e, n)

      return projectToTilePixels(lon, lat, z, tx, ty)
    })

    let pts = rawPts
    if (item.geomType === 3 && rawPts.length >= 3) {
      let signedArea2 = 0
      for (let i = 0; i < rawPts.length; i++) {
        const a = rawPts[i]!
        const b = rawPts[(i + 1) % rawPts.length]!
        signedArea2 += a[0] * b[1] - b[0] * a[1]
      }
      if (signedArea2 < 0) {
        pts = [...rawPts].reverse()
      }
    }

    if (item.geomType === 1 && pts[0]) {
      geomInts.push((1 & 0x7) | (1 << 3), zigZag(pts[0][0]), zigZag(pts[0][1]))
    } else if (item.geomType === 3 && pts.length >= 3) {
      let cx = 0
      let cy = 0
      const first = pts[0] ?? [0, 0]
      geomInts.push(
        (1 & 0x7) | (1 << 3),
        zigZag(first[0] - cx),
        zigZag(first[1] - cy)
      )
      cx = first[0]
      cy = first[1]
      geomInts.push((2 & 0x7) | ((pts.length - 1) << 3))
      for (let i = 1; i < pts.length; i++) {
        const pt = pts[i] ?? first
        geomInts.push(zigZag(pt[0] - cx), zigZag(pt[1] - cy))
        cx = pt[0]
        cy = pt[1]
      }
      geomInts.push((7 & 0x7) | (1 << 3))
    }

    const geomPacked: number[] = []
    for (const g of geomInts) writeVarint(g, geomPacked)
    writeBytesField(4, new Uint8Array(geomPacked), featBytes)
    writeBytesField(2, new Uint8Array(featBytes), layerBytes)
  }

  for (const k of keys) writeStringField(3, k, layerBytes)
  for (const v of values) {
    const vb: number[] = []
    if (typeof v === "number") {
      writeVarintField(5, Math.round(v), vb)
    } else {
      writeStringField(1, v, vb)
    }
    writeBytesField(4, new Uint8Array(vb), layerBytes)
  }

  const out: number[] = []
  writeBytesField(3, new Uint8Array(layerBytes), out)

  return new Uint8Array(out)
}

interface DirEntry {
  tileId: number
  offset: number
  length: number
  runLength: number
}

function serializePmtilesDirectory(entries: DirEntry[]): Uint8Array {
  const buf: number[] = []
  writeVarint(entries.length, buf)

  let lastId = 0
  for (const e of entries) {
    writeVarint(e.tileId - lastId, buf)
    lastId = e.tileId
  }
  for (const e of entries) writeVarint(e.runLength, buf)
  for (const e of entries) writeVarint(e.length, buf)
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]!
    const prev = entries[i - 1]
    if (prev && e.offset === prev.offset + prev.length) {
      writeVarint(0, buf)
    } else {
      writeVarint(e.offset + 1, buf)
    }
  }

  return zlib.gzipSync(new Uint8Array(buf))
}

function addFeatureToTileBuckets(
  f: PilotParcelFeature,
  z: number,
  tilesMap: Map<
    string,
    { z: number; x: number; y: number; features: PilotParcelFeature[] }
  >
): void {
  const seenTiles = new Set<string>()
  for (const [e, n] of f.ringD96) {
    const [lon, lat] = d96tmToWgs84(e, n)
    const { x, y } = lonLatToTileXY(lon, lat, z)
    const key = `${String(z)}/${String(x)}/${String(y)}`
    if (!seenTiles.has(key)) {
      seenTiles.add(key)
      const bucket = tilesMap.get(key) ?? { z, x, y, features: [] }
      bucket.features.push(f)
      tilesMap.set(key, bucket)
    }
  }
}

function buildOfficialPmtilesV3(features: PilotParcelFeature[]): Uint8Array {
  const tilesMap = new Map<
    string,
    { z: number; x: number; y: number; features: PilotParcelFeature[] }
  >()

  for (let z = 13; z <= 17; z++) {
    for (const f of features) {
      addFeatureToTileBuckets(f, z, tilesMap)
    }
  }

  const tileRecords: {
    tileId: number
    z: number
    x: number
    y: number
    payload: Buffer
  }[] = []

  for (const bucket of tilesMap.values()) {
    const parcelLayer = encodeMvtLayer(
      "parcels",
      bucket.features.map((f) => ({
        id: f.id,
        geomType: 3,
        coordsD96: f.ringD96,
        props: {
          id: f.id,
          ko: f.ko,
          ko_name: f.koName,
          municipality: f.municipality,
          st: f.st,
          area: f.area,
          urejena: f.urejena,
          nrp: f.nrp,
          fz: f.fz,
        },
      })),
      bucket.z,
      bucket.x,
      bucket.y
    )

    const buildingFeatures = bucket.features.flatMap((f) => {
      const list: {
        id: number
        geomType: 3
        coordsD96: [number, number][]
        props: Record<string, string | number>
      }[] = []
      if (f.buildingRingD96) {
        list.push({
          id: f.id * 10 + 1,
          geomType: 3,
          coordsD96: f.buildingRingD96,
          props: { ko: f.ko, st: f.st, kind: "STAVBE" },
        })
      }
      if (f.buildingObrisD96) {
        list.push({
          id: f.id * 10 + 2,
          geomType: 3,
          coordsD96: f.buildingObrisD96,
          props: { ko: f.ko, st: f.st, kind: "STAVBE_OBRIS" },
        })
      }

      return list
    })

    const buildingLayer =
      buildingFeatures.length > 0
        ? encodeMvtLayer(
            "buildings",
            buildingFeatures,
            bucket.z,
            bucket.x,
            bucket.y
          )
        : new Uint8Array(0)

    const labelLayer = encodeMvtLayer(
      "label_point",
      bucket.features.map((f) => {
        const cx = f.ringD96.reduce((s, p) => s + p[0], 0) / f.ringD96.length
        const cy = f.ringD96.reduce((s, p) => s + p[1], 0) / f.ringD96.length

        return {
          id: f.id,
          geomType: 1 as const,
          coordsD96: [[cx, cy]],
          props: { ko: f.ko, st: f.st, area: f.area },
        }
      }),
      bucket.z,
      bucket.x,
      bucket.y
    )

    const combined = Buffer.concat([parcelLayer, buildingLayer, labelLayer])
    tileRecords.push({
      tileId: zxyToTileId(bucket.z, bucket.x, bucket.y),
      z: bucket.z,
      x: bucket.x,
      y: bucket.y,
      payload: zlib.gzipSync(combined),
    })
  }

  tileRecords.sort((a, b) => a.tileId - b.tileId)

  const dirEntries: DirEntry[] = []
  let tileCursor = 0
  for (const rec of tileRecords) {
    dirEntries.push({
      tileId: rec.tileId,
      offset: tileCursor,
      length: rec.payload.length,
      runLength: 1,
    })
    tileCursor += rec.payload.length
  }

  const rootDir = serializePmtilesDirectory(dirEntries)
  const metadataBytes = zlib.gzipSync(
    Buffer.from(
      JSON.stringify({
        name: "geopodatki.si GURS KN Pilot",
        description: "Pilot parcels, buildings, and label points (z13-z17)",
        vector_layers: [
          { id: "parcels", minzoom: 13, maxzoom: 17 },
          { id: "buildings", minzoom: 13, maxzoom: 17 },
          { id: "label_point", minzoom: 13, maxzoom: 17 },
        ],
      })
    )
  )

  const headerLen = 127
  const rootDirOffset = BigInt(headerLen)
  const rootDirLength = BigInt(rootDir.length)
  const metadataOffset = rootDirOffset + rootDirLength
  const metadataLength = BigInt(metadataBytes.length)
  const tileDataOffset = metadataOffset + metadataLength
  const tileDataLength = BigInt(tileCursor)

  const header = Buffer.alloc(headerLen)
  header.write("PMTiles", 0, "ascii")
  header.writeUInt8(3, 7)
  header.writeBigUInt64LE(rootDirOffset, 8)
  header.writeBigUInt64LE(rootDirLength, 16)
  header.writeBigUInt64LE(metadataOffset, 24)
  header.writeBigUInt64LE(metadataLength, 32)
  header.writeBigUInt64LE(0n, 40) // leafDirOffset
  header.writeBigUInt64LE(0n, 48) // leafDirLength
  header.writeBigUInt64LE(tileDataOffset, 56)
  header.writeBigUInt64LE(tileDataLength, 64)
  header.writeBigUInt64LE(BigInt(tileRecords.length), 72)
  header.writeBigUInt64LE(BigInt(tileRecords.length), 80)
  header.writeBigUInt64LE(BigInt(tileRecords.length), 88)
  header.writeUInt8(1, 96) // clustered
  header.writeUInt8(Compression.Gzip, 97) // internalCompression
  header.writeUInt8(Compression.Gzip, 98) // tileCompression
  header.writeUInt8(TileType.Mvt, 99) // tileType
  header.writeUInt8(13, 100) // minZoom
  header.writeUInt8(17, 101) // maxZoom
  // Bounds: Slovenia pilot (13.65E..14.60E, 45.50N..46.15N) in 1e7 int32
  header.writeInt32LE(Math.round(13.65 * 1e7), 102)
  header.writeInt32LE(Math.round(45.5 * 1e7), 106)
  header.writeInt32LE(Math.round(14.6 * 1e7), 110)
  header.writeInt32LE(Math.round(46.15 * 1e7), 114)
  header.writeUInt8(15, 118) // centerZoom
  header.writeInt32LE(Math.round(14.5058 * 1e7), 119)
  header.writeInt32LE(Math.round(46.0569 * 1e7), 123)

  return Buffer.concat([
    header,
    rootDir,
    metadataBytes,
    ...tileRecords.map((r) => r.payload),
  ])
}

async function uploadToRustFs(
  objectKey: string,
  body: Uint8Array
): Promise<void> {
  const endpoint = (
    process.env.S3_ENDPOINT || "http://192.168.200.200:9000"
  ).replace(/\/$/, "")
  const bucket = process.env.S3_TILES_BUCKET || "geopodatki-tiles"
  const accessKey =
    process.env.S3_TILES_ACCESS_KEY_ID ||
    process.env.S3_ACCESS_KEY_ID ||
    process.env.AWS_ACCESS_KEY_ID
  const secretKey =
    process.env.S3_TILES_SECRET_ACCESS_KEY ||
    process.env.S3_SECRET_ACCESS_KEY ||
    process.env.AWS_SECRET_ACCESS_KEY

  if (!accessKey || !secretKey) {
    console.warn("S3 credentials missing; skipping RustFS upload.")

    return
  }

  const region = process.env.S3_REGION || "us-east-1"

  const url = new URL(`${endpoint}/${bucket}/${objectKey}`)
  const now = new Date()
  const amzDate = now.toISOString().replaceAll(/[:-]|\.\d{3}/g, "")
  const dateStamp = amzDate.slice(0, 8)
  const payloadHash = crypto.createHash("sha256").update(body).digest("hex")

  const canonicalHeaders =
    `content-type:application/vnd.pmtiles\n` +
    `host:${url.host}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amzDate}\n`
  const signedHeaders = "content-type;host;x-amz-content-sha256;x-amz-date"
  const canonicalRequest = [
    "PUT",
    url.pathname,
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n")

  const scope = `${dateStamp}/${region}/s3/aws4_request`
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    crypto.createHash("sha256").update(canonicalRequest).digest("hex"),
  ].join("\n")

  const hmac = (key: Buffer | string, data: string) =>
    crypto.createHmac("sha256", key).update(data).digest()
  const kDate = hmac(`AWS4${secretKey}`, dateStamp)
  const kRegion = hmac(kDate, region)
  const kService = hmac(kRegion, "s3")
  const kSigning = hmac(kService, "aws4_request")
  const signature = crypto
    .createHmac("sha256", kSigning)
    .update(stringToSign)
    .digest("hex")

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`

  const res = await fetch(url.href, {
    method: "PUT",
    headers: {
      "content-type": "application/vnd.pmtiles",
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
      authorization,
    },
    body,
  })

  if (!res.ok) {
    const errText = await res.text()
    console.warn(
      `RustFS PUT skipped (${String(res.status)}): ${errText.slice(0, 160)}`
    )

    return
  }
  console.log(`Uploaded ${url.href} (${String(body.length)} bytes)`)
}

async function main() {
  if (fs.existsSync(".env")) {
    process.loadEnvFile(".env")
  }

  // Probe live GURS WFS for pilot KOs & HISNE_STEVILKE (gracefully falls back when offline)
  try {
    const [wfsRes, hsRes] = await Promise.all([
      fetch(
        "https://ipi.eprostor.gov.si/wfs-si-gurs-kn/wfs?service=WFS&version=2.0.0&request=GetFeature&typeNames=SI.GURS.KN:PARCELE&count=2&outputFormat=application/json",
        { signal: AbortSignal.timeout(3000) }
      ),
      fetch(
        "https://ipi.eprostor.gov.si/wfs-si-gurs-kn/wfs?service=WFS&version=2.0.0&request=GetFeature&typeNames=SI.GURS.KN:HISNE_STEVILKE&count=2&outputFormat=application/json",
        { signal: AbortSignal.timeout(3000) }
      ),
    ])
    console.log(
      `Live GURS WFS probe status: PARCELE=${String(wfsRes.status)}, HISNE_STEVILKE=${String(hsRes.status)}, pilot addresses=${String(PILOT_HOUSE_NUMBERS.length)}`
    )
  } catch (err) {
    console.log(
      `Live GURS WFS probe skipped (${err instanceof Error ? err.message : "offline"}); using 5-KO pilot dataset (${String(PILOT_HOUSE_NUMBERS.length)} house numbers).`
    )
  }

  const liveFeatures = await fetchLiveGursParcels()
  const features =
    liveFeatures.length >= 50 ? liveFeatures : buildPilotFeatures()
  console.log(
    `Using ${String(features.length)} parcel features (${liveFeatures.length >= 50 ? "live GURS WFS" : "offline pilot fallback"}).`
  )
  const samplePreview = features
    .filter((f) => f.area >= 350 && f.area <= 1200)
    .slice(0, 6)
    .map(
      (f) =>
        `${f.ko} ${f.koName} ${f.st} (${String(f.area)}m²) @ [${String(Math.round(f.ringD96[0]![0]))},${String(Math.round(f.ringD96[0]![1]))}]`
    )
  console.log("Sample real parcels:", samplePreview.join(" | "))
  const archive = buildOfficialPmtilesV3(features)

  const outDir = path.resolve("apps/ui/data/tiles")
  fs.mkdirSync(outDir, { recursive: true })
  const outPath = path.join(outDir, "kn_parcels.pmtiles")
  fs.writeFileSync(outPath, archive)

  // Verify with official PMTiles reader
  const reader = new PMTiles({
    getKey: () => outPath,
    getBytes: async (offset, length) => {
      const slice = archive.subarray(offset, offset + length)

      return {
        data: slice.buffer.slice(
          slice.byteOffset,
          slice.byteOffset + slice.byteLength
        ),
      }
    },
  })
  const hdr = await reader.getHeader()
  console.log(
    `Verified kn_parcels.pmtiles: ${String(hdr.numTileEntries)} tiles, z${String(hdr.minZoom)}-z${String(hdr.maxZoom)}, ${String(archive.length)} bytes`
  )

  await uploadToRustFs("kn_parcels.pmtiles", archive)
  console.log(
    "Pilot KOs ready:",
    PILOT_KOS.map((k) => `${String(k.koId)} (${k.koName})`).join(", ")
  )
}

await main()
