import fs from "node:fs"
import path from "node:path"

import type { NextRequest } from "next/server"

const DEFAULT_TILES_BASE = "http://192.168.200.200:9000/geopodatki-tiles"

function resolveTilesBase(): string | null {
  const candidates = [
    process.env.TILES_INTERNAL_URL?.trim(),
    process.env.PMTILES_URL?.trim(),
    process.env.NEXT_PUBLIC_TILES_BASE_URL?.trim(),
  ]
  for (const raw of candidates) {
    if (raw) {
      return raw.replace(/\/$/, "")
    }
  }
  if (process.env.NODE_ENV === "production") {
    return null
  }

  return DEFAULT_TILES_BASE
}

function buildTargetTileUrl(baseUrl: string, relPath: string): string {
  if (baseUrl.endsWith(".pmtiles")) {
    if (relPath === path.basename(baseUrl)) {
      return baseUrl
    }

    return `${baseUrl.slice(0, baseUrl.lastIndexOf("/"))}/${relPath}`
  }

  return `${baseUrl}/${relPath}`
}

function sanitizeSegments(segments: string[]): string | null {
  if (segments.length === 0) return null
  for (const seg of segments) {
    if (!seg || seg === "." || seg === ".." || !/^[\w.-]+$/.test(seg)) {
      return null
    }
  }

  return segments.join("/")
}

function serveLocalTileFallback(
  relPath: string,
  rangeHeader: string | null,
  method: "GET" | "HEAD"
): Response | null {
  const localPath = path.resolve(process.cwd(), "data/tiles", relPath)
  if (!fs.existsSync(localPath)) {
    return null
  }
  const stat = fs.statSync(localPath)
  const total = stat.size

  if (rangeHeader) {
    const match = /^bytes=(\d+)-(\d*)$/.exec(rangeHeader.trim())
    if (match) {
      const start = Number(match[1])
      const end = match[2] ? Math.min(Number(match[2]), total - 1) : total - 1
      if (start <= end && start < total) {
        const len = end - start + 1
        const buf = Buffer.alloc(len)
        const fd = fs.openSync(localPath, "r")
        try {
          fs.readSync(fd, buf, 0, len, start)
        } finally {
          fs.closeSync(fd)
        }

        return new Response(method === "HEAD" ? null : buf, {
          status: 206,
          headers: {
            "content-type": "application/vnd.pmtiles",
            "content-length": String(len),
            "content-range": `bytes ${String(start)}-${String(end)}/${String(total)}`,
            "accept-ranges": "bytes",
            "cache-control": "public, max-age=86400",
          },
        })
      }
    }
  }

  const full = method === "HEAD" ? null : fs.readFileSync(localPath)

  return new Response(full, {
    status: 200,
    headers: {
      "content-type": "application/vnd.pmtiles",
      "content-length": String(total),
      "accept-ranges": "bytes",
      "cache-control": "public, max-age=86400",
    },
  })
}

async function proxyTileRequest(
  req: NextRequest,
  pathSegments: string[],
  method: "GET" | "HEAD"
): Promise<Response> {
  const relPath = sanitizeSegments(pathSegments)
  if (!relPath) {
    return new Response("Neveljavna pot do ploščic.", { status: 400 })
  }

  const range = req.headers.get("range")
  const baseUrl = resolveTilesBase()
  if (!baseUrl) {
    const localRes = serveLocalTileFallback(relPath, range, method)
    if (localRes) return localRes

    return new Response("Strežnik vektorskih ploščic ni konfiguriran.", {
      status: 503,
    })
  }

  const targetUrl = buildTargetTileUrl(baseUrl, relPath)
  const headers = new Headers()
  if (range) {
    headers.set("range", range)
  }

  try {
    const upstream = await fetch(targetUrl, {
      method,
      headers,
      signal: AbortSignal.timeout(10_000),
    })

    if (!upstream.ok && upstream.status !== 206) {
      const localRes = serveLocalTileFallback(relPath, range, method)
      if (localRes) return localRes
    }

    const outHeaders = new Headers()
    for (const key of [
      "content-type",
      "content-length",
      "content-range",
      "accept-ranges",
      "etag",
      "last-modified",
      "cache-control",
    ]) {
      const val = upstream.headers.get(key)
      if (val) {
        outHeaders.set(key, val)
      }
    }
    if (!outHeaders.has("accept-ranges")) {
      outHeaders.set("accept-ranges", "bytes")
    }
    if (!outHeaders.has("cache-control")) {
      outHeaders.set("cache-control", "public, max-age=86400")
    }

    return new Response(method === "HEAD" ? null : upstream.body, {
      status: upstream.status,
      headers: outHeaders,
    })
  } catch {
    const localRes = serveLocalTileFallback(relPath, range, method)
    if (localRes) return localRes

    return new Response("Strežnik vektorskih ploščic ni dosegljiv.", {
      status: 502,
    })
  }
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path: segs } = await context.params

  return proxyTileRequest(req, segs, "GET")
}

export async function HEAD(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path: segs } = await context.params

  return proxyTileRequest(req, segs, "HEAD")
}
