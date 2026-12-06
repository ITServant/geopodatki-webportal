import type { NextRequest } from "next/server"

const DEFAULT_TILES_BASE = "http://192.168.200.200:9000/geopodatki-tiles"

function resolveTilesBase(): string {
  const internal = process.env.TILES_INTERNAL_URL?.trim()
  if (internal) return internal.replace(/\/$/, "")
  const pub = process.env.NEXT_PUBLIC_TILES_BASE_URL?.trim()
  if (pub) return pub.replace(/\/$/, "")

  return DEFAULT_TILES_BASE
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

async function proxyTileRequest(
  req: NextRequest,
  pathSegments: string[],
  method: "GET" | "HEAD"
): Promise<Response> {
  const relPath = sanitizeSegments(pathSegments)
  if (!relPath) {
    return new Response("Neveljavna pot do ploščic.", { status: 400 })
  }

  const targetUrl = `${resolveTilesBase()}/${relPath}`
  const headers = new Headers()
  const range = req.headers.get("range")
  if (range) {
    headers.set("range", range)
  }

  try {
    const upstream = await fetch(targetUrl, {
      method,
      headers,
      signal: AbortSignal.timeout(10_000),
    })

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
      outHeaders.set("cache-control", "public, max-age=3600")
    }

    return new Response(method === "HEAD" ? null : upstream.body, {
      status: upstream.status,
      headers: outHeaders,
    })
  } catch {
    return new Response("Strežnik vektorskih ploščic ni dosegljiv.", {
      status: 502,
    })
  }
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params

  return proxyTileRequest(req, path, "GET")
}

export async function HEAD(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params

  return proxyTileRequest(req, path, "HEAD")
}
