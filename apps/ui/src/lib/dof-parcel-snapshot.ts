import type { GeoParcelFound } from "./analiza-export-gate"

export interface ParcelBboxD96 {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

export interface DofSnapshotResult {
  pngBytes: Uint8Array
  bbox: ParcelBboxD96
  width: number
  height: number
}

const GURS_DOF_WMS_URL = "https://ipi.eprostor.gov.si/wms-si-gurs-dts/wms"
const MAX_WIDTH_PX = 1024
const MAX_HEIGHT_PX = 768
const DOF_TIMEOUT_MS = 2500

export function computeParcelSnapshotBbox(
  summary: GeoParcelFound,
  marginRatio = 0.25
): ParcelBboxD96 | null {
  const rings = [
    ...(summary.linkedParcels?.length
      ? summary.linkedParcels.map((lp) => lp.ringD96)
      : [summary.parcelRingD96]),
    ...(summary.buildingRingsD96 ?? []),
  ].filter((r): r is [number, number][] => Array.isArray(r) && r.length >= 3)

  const allPts = rings.flat()
  if (allPts.length < 3) {
    return null
  }

  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity

  for (const [x, y] of allPts) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (x > maxX) maxX = x
    if (y > maxY) maxY = y
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    return null
  }

  const spanX = Math.max(10, maxX - minX)
  const spanY = Math.max(10, maxY - minY)
  const padX = Math.max(10, spanX * marginRatio)
  const padY = Math.max(10, spanY * marginRatio)

  return {
    minX: minX - padX,
    minY: minY - padY,
    maxX: maxX + padX,
    maxY: maxY + padY,
  }
}

function isPngBuffer(buf: Uint8Array): boolean {
  return (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  )
}

export async function fetchDofParcelSnapshot(
  summary: GeoParcelFound
): Promise<DofSnapshotResult | null> {
  const bbox = computeParcelSnapshotBbox(summary, 0.25)
  if (!bbox) {
    return null
  }

  const spanX = Math.max(1, bbox.maxX - bbox.minX)
  const spanY = Math.max(1, bbox.maxY - bbox.minY)
  const targetRatio = MAX_WIDTH_PX / MAX_HEIGHT_PX

  let width: number
  let height: number

  if (spanX / spanY >= targetRatio) {
    width = MAX_WIDTH_PX
    height = Math.max(
      256,
      Math.min(MAX_HEIGHT_PX, Math.round((MAX_WIDTH_PX * spanY) / spanX))
    )
  } else {
    height = MAX_HEIGHT_PX
    width = Math.max(
      256,
      Math.min(MAX_WIDTH_PX, Math.round((MAX_HEIGHT_PX * spanX) / spanY))
    )
  }

  const bboxParam = [
    bbox.minX.toFixed(2),
    bbox.minY.toFixed(2),
    bbox.maxX.toFixed(2),
    bbox.maxY.toFixed(2),
  ].join(",")

  const url =
    GURS_DOF_WMS_URL +
    `?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap` +
    `&LAYERS=SI.GURS.ZPDZ:DOF025&STYLES=&FORMAT=image/png` +
    `&SRS=EPSG:3794&WIDTH=${String(width)}&HEIGHT=${String(height)}` +
    `&BBOX=${encodeURIComponent(bboxParam)}`

  try {
    const res = await fetch(url, {
      headers: {
        "user-agent": "geopodatki.si/1.0 (+https://geopodatki.si)",
        accept: "image/png,image/*;q=0.8",
      },
      signal: AbortSignal.timeout(DOF_TIMEOUT_MS),
    })

    if (!res.ok) {
      return null
    }

    const ct = (res.headers.get("content-type") ?? "").toLowerCase()
    if (!ct.includes("image/png")) {
      return null
    }

    const bytes = new Uint8Array(await res.arrayBuffer())
    if (!isPngBuffer(bytes)) {
      return null
    }

    return { pngBytes: bytes, bbox, width, height }
  } catch {
    return null
  }
}
