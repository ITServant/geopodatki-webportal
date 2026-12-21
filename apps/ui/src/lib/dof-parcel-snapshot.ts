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
const TARGET_WIDTH_PX = 1024
const TARGET_HEIGHT_PX = 800

export const PDF_MAP_ASPECT_RATIO = TARGET_WIDTH_PX / TARGET_HEIGHT_PX
const DOF_TIMEOUT_MS = 10_000
const MIN_VALID_ORTHOPHOTO_BYTES = 2000

export function computeParcelSnapshotBbox(
  summary: GeoParcelFound,
  marginRatio = 0.25,
  targetAspect: number | null = PDF_MAP_ASPECT_RATIO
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

  const rawSpanX = Math.max(10, maxX - minX)
  const rawSpanY = Math.max(10, maxY - minY)
  const padX = Math.max(10, rawSpanX * marginRatio)
  const padY = Math.max(10, rawSpanY * marginRatio)

  let spanX = rawSpanX + padX * 2
  let spanY = rawSpanY + padY * 2

  if (targetAspect && targetAspect > 0) {
    const currentAspect = spanX / spanY
    if (currentAspect < targetAspect) {
      spanX = spanY * targetAspect
    } else if (currentAspect > targetAspect) {
      spanY = spanX / targetAspect
    }
  }

  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2

  return {
    minX: cx - spanX / 2,
    minY: cy - spanY / 2,
    maxX: cx + spanX / 2,
    maxY: cy + spanY / 2,
  }
}

function isJpegBuffer(buf: Uint8Array): boolean {
  return (
    buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
  )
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
  const attempts: {
    marginRatio: number
    minGsdM: number
    minSpanXM: number
    format: "image/jpeg" | "image/png"
  }[] = [
    { marginRatio: 0.25, minGsdM: 0.14, minSpanXM: 64, format: "image/jpeg" },
    { marginRatio: 0.35, minGsdM: 0.2, minSpanXM: 80, format: "image/jpeg" },
    { marginRatio: 0.45, minGsdM: 0.25, minSpanXM: 100, format: "image/png" },
  ]

  for (const cfg of attempts) {
    const rawBbox = computeParcelSnapshotBbox(
      summary,
      cfg.marginRatio,
      PDF_MAP_ASPECT_RATIO
    )
    if (!rawBbox) {
      return null
    }

    // Small parcels (e.g. 56–82 m²) otherwise clamp to width=400 with GSD < 0.10 m/px,
    // causing GURS SI.GURS.ZPDZ:DOF025 to return blank white tiles (MinScaleDenominator).
    const rawSpanX = Math.max(1, rawBbox.maxX - rawBbox.minX)
    const cx = (rawBbox.minX + rawBbox.maxX) / 2
    const cy = (rawBbox.minY + rawBbox.maxY) / 2
    const effectiveSpanX = Math.max(rawSpanX, cfg.minSpanXM)
    const effectiveSpanY = effectiveSpanX / PDF_MAP_ASPECT_RATIO
    const bbox: ParcelBboxD96 = {
      minX: cx - effectiveSpanX / 2,
      minY: cy - effectiveSpanY / 2,
      maxX: cx + effectiveSpanX / 2,
      maxY: cy + effectiveSpanY / 2,
    }

    const spanX = effectiveSpanX
    const width = Math.max(
      400,
      Math.min(TARGET_WIDTH_PX, Math.floor(spanX / cfg.minGsdM))
    )
    const height = Math.max(312, Math.round(width / PDF_MAP_ASPECT_RATIO))

    const bboxParam = [
      bbox.minX.toFixed(2),
      bbox.minY.toFixed(2),
      bbox.maxX.toFixed(2),
      bbox.maxY.toFixed(2),
    ].join(",")

    const url =
      GURS_DOF_WMS_URL +
      `?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap` +
      `&LAYERS=SI.GURS.ZPDZ:DOF025&STYLES=&FORMAT=${encodeURIComponent(cfg.format)}` +
      `&SRS=EPSG:3794&WIDTH=${String(width)}&HEIGHT=${String(height)}` +
      `&BBOX=${encodeURIComponent(bboxParam)}`

    try {
      const res = await fetch(url, {
        headers: {
          "user-agent": "geopodatki.si/1.0 (+https://geopodatki.si)",
          accept: "image/jpeg,image/png,image/*;q=0.8",
        },
        signal: AbortSignal.timeout(DOF_TIMEOUT_MS),
      })

      if (!res.ok) {
        continue
      }

      const ct = (res.headers.get("content-type") ?? "").toLowerCase()
      if (!ct.includes("image/jpeg") && !ct.includes("image/png")) {
        continue
      }

      const bytes = new Uint8Array(await res.arrayBuffer())
      if (
        bytes.byteLength < MIN_VALID_ORTHOPHOTO_BYTES ||
        (!isJpegBuffer(bytes) && !isPngBuffer(bytes))
      ) {
        continue
      }

      return { pngBytes: bytes, bbox, width, height }
    } catch {
      // Fall through to wider GSD / PNG fallback
    }
  }

  return null
}
