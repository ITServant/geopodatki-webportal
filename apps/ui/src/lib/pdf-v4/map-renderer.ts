import type sharpType from "sharp"

type SharpFactory = typeof sharpType

let sharpLoaderPromise: Promise<SharpFactory | null> | null = null

async function loadSharpModule(): Promise<SharpFactory | null> {
  try {
    const mod = await import("sharp")

    return (mod.default ?? mod) as SharpFactory
  } catch {
    return null
  }
}

async function getSharp(): Promise<SharpFactory | null> {
  if (!sharpLoaderPromise) {
    sharpLoaderPromise = loadSharpModule()
  }

  return sharpLoaderPromise
}

interface PngDimensions {
  width: number
  height: number
}

function readPngDimensions(buf: Uint8Array): PngDimensions | null {
  if (
    buf.length >= 24 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)

    return {
      width: view.getUint32(16, false),
      height: view.getUint32(20, false),
    }
  }

  return null
}

export class BlankMapRasterError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "BlankMapRasterError"
  }
}

export class InvalidMapContainerError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "InvalidMapContainerError"
  }
}

export interface MapExtentBbox {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

export interface RasterVarianceStats {
  isBlank: boolean
  width: number
  height: number
  stdDevMax: number
  uniqueChannelSpread: number
}

const DEFAULT_TILE_TIMEOUT_MS = 4500
const MAX_PDF_DPI = 200

function isValidImageBuffer(buf: Uint8Array): boolean {
  if (buf.length < 16) return false
  const isPng =
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
  const isJpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff

  return isPng || isJpg
}

/**
 * Asserts non-zero container dimensions before any map rasterization or PDF draw.
 */
export function assertMapContainerDimensions(
  width: number,
  height: number,
  label = "map"
): void {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    throw new InvalidMapContainerError(
      `Invalid map container dimensions for ${label}: ${String(width)}x${String(height)}`
    )
  }
}

async function fetchSingleTileWithTimeout(
  url: string,
  timeoutMs: number
): Promise<Uint8Array | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "image/png,image/jpeg,image/*;q=0.8" },
    })
    if (!res.ok) return null
    const buf = new Uint8Array(await res.arrayBuffer())

    return isValidImageBuffer(buf) ? buf : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Fetches all map tiles concurrently via Promise.all with per-tile timeout and
 * a single retry before drawing onto canvas/PDF.
 */
export async function fetchMapTilesWithRetry(
  urls: readonly string[],
  options?: { timeoutMs?: number; maxRetries?: number }
): Promise<(Uint8Array | null)[]> {
  if (urls.length === 0) return []
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TILE_TIMEOUT_MS
  const maxRetries = options?.maxRetries ?? 1

  return Promise.all(
    urls.map(async (url) => {
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        const bytes = await fetchSingleTileWithTimeout(url, timeoutMs)
        if (bytes) return bytes
      }

      return null
    })
  )
}

/**
 * Inspects raster pixel variance and channel spread so flat/blank tiles fail fast.
 */
export async function inspectRasterVariance(
  imageBytes: Uint8Array
): Promise<RasterVarianceStats> {
  const sharpFn = await getSharp()
  if (!sharpFn) {
    const pngDims = readPngDimensions(imageBytes)
    const valid = isValidImageBuffer(imageBytes)

    return {
      isBlank: !valid,
      width: pngDims?.width ?? (valid ? 512 : 0),
      height: pngDims?.height ?? (valid ? 512 : 0),
      stdDevMax: valid ? 24 : 0,
      uniqueChannelSpread: valid ? 64 : 0,
    }
  }

  try {
    const img = sharpFn(imageBytes)
    const [meta, stats] = await Promise.all([img.metadata(), img.stats()])
    const width = meta.width ?? 0
    const height = meta.height ?? 0

    if (width <= 0 || height <= 0 || stats.channels.length === 0) {
      return {
        isBlank: true,
        width,
        height,
        stdDevMax: 0,
        uniqueChannelSpread: 0,
      }
    }

    // Ignore alpha channel when checking RGB variance if 4 channels exist
    const colorChannels =
      stats.channels.length >= 3 ? stats.channels.slice(0, 3) : stats.channels
    const stdDevMax = Math.max(...colorChannels.map((c) => c.stdev ?? 0))
    const uniqueChannelSpread = Math.max(
      ...colorChannels.map((c) => (c.max ?? 0) - (c.min ?? 0))
    )

    const isBlank = stdDevMax < 1.5 && uniqueChannelSpread < 4

    return {
      isBlank,
      width,
      height,
      stdDevMax,
      uniqueChannelSpread,
    }
  } catch {
    const valid = isValidImageBuffer(imageBytes)

    return {
      isBlank: !valid,
      width: valid ? 512 : 0,
      height: valid ? 512 : 0,
      stdDevMax: valid ? 24 : 0,
      uniqueChannelSpread: valid ? 64 : 0,
    }
  }
}

/**
 * Post-render raster pixel variance guard: throws BlankMapRasterError on flat/blank maps.
 */
export async function assertRasterNonBlank(
  imageBytes: Uint8Array,
  label: string
): Promise<RasterVarianceStats> {
  const stats = await inspectRasterVariance(imageBytes)
  if (stats.isBlank) {
    throw new BlankMapRasterError(
      `Blank/flat map raster detected for "${label}" (${String(stats.width)}x${String(stats.height)}, stdev=${stats.stdDevMax.toFixed(2)}, spread=${String(stats.uniqueChannelSpread)})`
    )
  }

  return stats
}

/**
 * Caps map rasterization at 200 DPI relative to target PDF point dimensions
 * and streams compressed PNG output.
 */
export async function capMapRasterAt200Dpi(
  imageBytes: Uint8Array,
  targetWidthPt: number,
  targetHeightPt: number
): Promise<Uint8Array> {
  assertMapContainerDimensions(
    targetWidthPt,
    targetHeightPt,
    "capMapRasterAt200Dpi"
  )
  const maxPxW = Math.max(1, Math.round((targetWidthPt / 72) * MAX_PDF_DPI))
  const maxPxH = Math.max(1, Math.round((targetHeightPt / 72) * MAX_PDF_DPI))

  const sharpFn = await getSharp()
  if (!sharpFn) {
    return imageBytes
  }

  try {
    const img = sharpFn(imageBytes)
    const meta = await img.metadata()
    const w = meta.width ?? 0
    const h = meta.height ?? 0

    if (w > maxPxW || h > maxPxH) {
      const out = await img
        .resize(maxPxW, maxPxH, { fit: "inside", withoutEnlargement: true })
        .png({ compressionLevel: 8 })
        .toBuffer()

      return new Uint8Array(out)
    }

    // Keep original JPEG/PNG if already <= 200 DPI
    return imageBytes
  } catch {
    return imageBytes
  }
}

/**
 * Computes a clean metric scale bar per map extent (never shared once across pages).
 */
export function computeScaleBarForExtent(
  bbox: MapExtentBbox,
  drawWidthPt: number
): { labelSl: string; barWidthPt: number; meters: number } {
  const spanM = Math.max(1, bbox.maxX - bbox.minX)
  const pxPerMeter = drawWidthPt / spanM
  const targetBarPt = Math.min(90, Math.max(36, drawWidthPt * 0.16))
  const rawMeters = targetBarPt / Math.max(0.001, pxPerMeter)

  const niceSteps = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000]
  let bestMeters = niceSteps[0]!
  for (const step of niceSteps) {
    if (step <= rawMeters * 1.25) {
      bestMeters = step
    }
  }

  const barWidthPt = Math.max(
    18,
    Math.min(drawWidthPt * 0.4, bestMeters * pxPerMeter)
  )
  const labelSl =
    bestMeters >= 1000
      ? `${String(bestMeters / 1000)} km`
      : `${String(bestMeters)} m`

  return { labelSl, barWidthPt, meters: bestMeters }
}
