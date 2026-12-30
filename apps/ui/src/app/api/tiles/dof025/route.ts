import fs from "node:fs/promises"
import path from "node:path"

import type { NextRequest } from "next/server"

import { BoundedRateLimiter, getTrustedClientIp } from "@/lib/rate-limit"

const BBOX_RE =
  /^-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?$/
const ORIGIN_SHIFT = 20_037_508.342789244
const SI_3857_BOUNDS = {
  minX: 1_460_000,
  minY: 5_640_000,
  maxX: 1_870_000,
  maxY: 5_950_000,
}
const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"])
const CACHE_ROOT =
  process.env.DOF_CACHE_DIR?.trim() ||
  path.join(/*turbopackIgnore: true*/ process.cwd(), ".next", "cache", "dof025")
const MEMORY_CACHE_LIMIT = 400
const MAX_DISK_CACHE_WRITES = 4000
const memoryTileCache = new Map<string, Uint8Array>()
const writtenDiskKeys: string[] = []
const dofMissLimiter = new BoundedRateLimiter(120, 60_000)

function zxyToMercatorBbox(z: number, x: number, y: number): string {
  const n = 2 ** z
  const worldSpan = 2 * ORIGIN_SHIFT
  const tileSpan = worldSpan / n
  const minX = -ORIGIN_SHIFT + x * tileSpan
  const maxX = minX + tileSpan
  const maxY = ORIGIN_SHIFT - y * tileSpan
  const minY = maxY - tileSpan

  return `${minX.toFixed(3)},${minY.toFixed(3)},${maxX.toFixed(3)},${maxY.toFixed(3)}`
}

function parseValidZxy(
  zParam: string | null,
  xParam: string | null,
  yParam: string | null
): [number, number, number] | null {
  if (zParam === null || xParam === null || yParam === null) return null
  const z = Number(zParam)
  const x = Number(xParam)
  const y = Number(yParam)
  if (
    Number.isSafeInteger(z) &&
    Number.isSafeInteger(x) &&
    Number.isSafeInteger(y) &&
    z >= 7 &&
    z <= 20 &&
    x >= 0 &&
    y >= 0 &&
    x < 2 ** z &&
    y < 2 ** z
  ) {
    return [z, x, y]
  }

  return null
}

function bboxIntersectsSlovenia(bboxStr: string): boolean {
  const parts = bboxStr.split(",").map(Number)
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
    return false
  }
  const [x1, y1, x2, y2] = parts as [number, number, number, number]
  if (x2 <= x1 || y2 <= y1) return false

  return (
    x2 >= SI_3857_BOUNDS.minX &&
    x1 <= SI_3857_BOUNDS.maxX &&
    y2 >= SI_3857_BOUNDS.minY &&
    y1 <= SI_3857_BOUNDS.maxY
  )
}

function getCacheRelativePath(
  zxy: [number, number, number] | null
): string | null {
  if (!zxy) return null

  return `${String(zxy[0])}/${String(zxy[1])}/${String(zxy[2])}.jpg`
}

function rememberInMemory(key: string, data: Uint8Array): void {
  if (memoryTileCache.size >= MEMORY_CACHE_LIMIT) {
    const oldest = memoryTileCache.keys().next().value
    if (oldest !== undefined) memoryTileCache.delete(oldest)
  }
  memoryTileCache.set(key, data)
}

async function readDiskTile(relPath: string): Promise<Uint8Array | null> {
  try {
    const fullPath = path.join(/*turbopackIgnore: true*/ CACHE_ROOT, relPath)
    const buf = await fs.readFile(/*turbopackIgnore: true*/ fullPath)

    return buf.byteLength > 0 ? new Uint8Array(buf) : null
  } catch {
    return null
  }
}

async function writeDiskTile(relPath: string, data: Uint8Array): Promise<void> {
  try {
    const fullPath = path.join(/*turbopackIgnore: true*/ CACHE_ROOT, relPath)
    await fs.mkdir(path.dirname(fullPath), { recursive: true })
    await fs.writeFile(/*turbopackIgnore: true*/ fullPath, data)
    writtenDiskKeys.push(relPath)
    if (writtenDiskKeys.length > MAX_DISK_CACHE_WRITES) {
      const oldest = writtenDiskKeys.shift()
      if (oldest && oldest !== relPath) {
        try {
          const oldPath = path.join(
            /*turbopackIgnore: true*/ CACHE_ROOT,
            oldest
          )
          await fs.unlink(/*turbopackIgnore: true*/ oldPath)
        } catch {
          // Ignore missing evicted cache file
        }
      }
    }
  } catch {
    // Non-fatal if cache directory is read-only
  }
}

export async function GET(req: NextRequest) {
  const zxy = parseValidZxy(
    req.nextUrl.searchParams.get("z"),
    req.nextUrl.searchParams.get("x"),
    req.nextUrl.searchParams.get("y")
  )
  let bbox = req.nextUrl.searchParams.get("bbox")?.trim() ?? ""

  if (!bbox && zxy) {
    bbox = zxyToMercatorBbox(zxy[0], zxy[1], zxy[2])
  }

  if (!BBOX_RE.test(bbox)) {
    return new Response("Neveljaven parameter bbox.", { status: 400 })
  }

  if (!bboxIntersectsSlovenia(bbox)) {
    return new Response(null, { status: 204 })
  }

  const relPath = getCacheRelativePath(zxy)
  if (relPath) {
    const memHit = memoryTileCache.get(relPath)
    if (memHit) {
      return new Response(Buffer.from(memHit), {
        status: 200,
        headers: {
          "content-type": "image/jpeg",
          "content-length": String(memHit.byteLength),
          "cache-control": "public, max-age=86400",
          "x-dof-cache": "HIT-MEM",
        },
      })
    }

    const diskHit = await readDiskTile(relPath)
    if (diskHit) {
      rememberInMemory(relPath, diskHit)

      return new Response(Buffer.from(diskHit), {
        status: 200,
        headers: {
          "content-type": "image/jpeg",
          "content-length": String(diskHit.byteLength),
          "cache-control": "public, max-age=86400",
          "x-dof-cache": "HIT-DISK",
        },
      })
    }
  }

  const clientIp = getTrustedClientIp(req.headers)
  if (!dofMissLimiter.check(clientIp).allowed) {
    return new Response("Preveč zahtevkov za posnetek.", { status: 429 })
  }

  const upstreamUrl =
    `https://ipi.eprostor.gov.si/wms-si-gurs-dts/wms` +
    `?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=SI.GURS.ZPDZ:DOF025_3857` +
    `&STYLES=&FORMAT=image/jpeg&CRS=EPSG:3857&WIDTH=512&HEIGHT=512&BBOX=${encodeURIComponent(bbox)}`

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await fetch(upstreamUrl, {
        headers: {
          "user-agent": "geopodatki.si/1.0 (+https://geopodatki.si)",
          accept: "image/jpeg,image/png,image/*;q=0.8",
        },
        signal: AbortSignal.timeout(9000),
      })
      const rawCt =
        (res.headers.get("content-type") ?? "")
          .split(";", 1)[0]
          ?.trim()
          .toLowerCase() ?? ""
      if (res.ok && ALLOWED_IMAGE_TYPES.has(rawCt)) {
        const bytes = new Uint8Array(await res.arrayBuffer())
        if (bytes.byteLength > 0) {
          if (relPath) {
            rememberInMemory(relPath, bytes)
            void writeDiskTile(relPath, bytes)
          }

          return new Response(Buffer.from(bytes), {
            status: 200,
            headers: {
              "content-type": rawCt,
              "content-length": String(bytes.byteLength),
              "cache-control": "public, max-age=86400",
              "x-dof-cache": "MISS",
            },
          })
        }
      }
      if (res.status >= 400 && res.status < 500) {
        return new Response(null, { status: 204 })
      }
    } catch {
      // Retry once on transient network/timeout error
    }
    if (attempt === 0) {
      await new Promise((resolve) => setTimeout(resolve, 150))
    }
  }

  return new Response("DOF025 upstream unavailable.", {
    status: 502,
    headers: { "cache-control": "no-store" },
  })
}
