import crypto from "node:crypto"
import fs from "node:fs/promises"
import path from "node:path"

import type { NextRequest } from "next/server"

const BBOX_RE =
  /^-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?$/
const ORIGIN_SHIFT = 20_037_508.342789244
const CACHE_ROOT = path.join(
  /*turbopackIgnore: true*/ process.cwd(),
  ".next",
  "cache",
  "dof025"
)
const MEMORY_CACHE_LIMIT = 400
const memoryTileCache = new Map<string, Uint8Array>()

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
    z >= 0 &&
    z <= 22 &&
    x >= 0 &&
    y >= 0
  ) {
    return [z, x, y]
  }

  return null
}

function getCacheRelativePath(
  zxy: [number, number, number] | null,
  bbox: string
): string {
  if (zxy) {
    return `${String(zxy[0])}/${String(zxy[1])}/${String(zxy[2])}.jpg`
  }
  const hash = crypto.createHash("sha256").update(bbox).digest("hex")

  return `bbox/${hash.slice(0, 2)}/${hash}.jpg`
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
    const buf = await fs.readFile(path.join(CACHE_ROOT, relPath))

    return buf.byteLength > 0 ? new Uint8Array(buf) : null
  } catch {
    return null
  }
}

async function writeDiskTile(relPath: string, data: Uint8Array): Promise<void> {
  try {
    const fullPath = path.join(CACHE_ROOT, relPath)
    await fs.mkdir(path.dirname(fullPath), { recursive: true })
    await fs.writeFile(fullPath, data)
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

  const relPath = getCacheRelativePath(zxy, bbox)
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
      const contentType = res.headers.get("content-type") ?? ""
      if (res.ok && contentType.startsWith("image/")) {
        const bytes = new Uint8Array(await res.arrayBuffer())
        if (bytes.byteLength > 0) {
          rememberInMemory(relPath, bytes)
          void writeDiskTile(relPath, bytes)

          return new Response(Buffer.from(bytes), {
            status: 200,
            headers: {
              "content-type": contentType,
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
