import { NextResponse, type NextRequest } from "next/server"

const LAYER_CONFIG: Record<
  string,
  undefined | { servicePath: string; layers: string }
> = {
  drsv_flood: {
    servicePath: "DRSV/Opozorilna_KP_new/MapServer",
    layers: "show:4016,4017,4018,4019,4028,4029",
  },
  drsv_vvo: {
    servicePath: "DRSV/Varstvo_voda/MapServer",
    layers: "show:5360,5361,5362",
  },
  geozs_landslide: {
    servicePath:
      "DRSV/Terensko_preverjeni_zemeljski_in_hribinski_plazovi__GeoZS/MapServer",
    layers: "show:4403",
  },
  arso_seismic: {
    servicePath: "DRSV/Ogrozena_obmocja/MapServer",
    layers: "show:4400",
  },
}

// 1x1 transparent PNG fallback when external geohub.gov.si times out
const TRANSPARENT_1X1_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49,
  0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06,
  0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44,
  0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01, 0x0d,
  0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42,
  0x60, 0x82,
])

function parseDimParam(raw: string | null): number {
  const num = Number(raw ?? 512)
  if (!Number.isFinite(num)) return 512

  return Math.min(1024, Math.max(128, Math.round(num)))
}

export async function GET(req: NextRequest) {
  const layer = req.nextUrl.searchParams.get("layer")?.trim() ?? ""
  const bbox = req.nextUrl.searchParams.get("bbox")?.trim() ?? ""
  const width = parseDimParam(req.nextUrl.searchParams.get("width"))
  const height = parseDimParam(req.nextUrl.searchParams.get("height"))

  const cfg = LAYER_CONFIG[layer]
  if (!cfg || !bbox) {
    return NextResponse.json(
      { error: "Manjkajoči ali neveljavni parametri sloja." },
      { status: 400 }
    )
  }

  const upstreamUrl =
    `https://geohub.gov.si/ags/rest/services/${cfg.servicePath}/export` +
    `?bbox=${encodeURIComponent(bbox)}` +
    `&bboxSR=3857&imageSR=3857` +
    `&size=${String(width)},${String(height)}` +
    `&format=png32&transparent=true&f=image&layers=${encodeURIComponent(cfg.layers)}`

  try {
    const upstream = await fetch(upstreamUrl, {
      signal: AbortSignal.timeout(4000),
      headers: { Accept: "image/png" },
    })
    if (!upstream.ok) {
      return new NextResponse(TRANSPARENT_1X1_PNG, {
        status: 200,
        headers: {
          "content-type": "image/png",
          "cache-control": "public, max-age=300",
        },
      })
    }
    const buf = new Uint8Array(await upstream.arrayBuffer())
    if (buf.byteLength < 8 || buf[0] !== 0x89 || buf[1] !== 0x50) {
      return new NextResponse(TRANSPARENT_1X1_PNG, {
        status: 200,
        headers: {
          "content-type": "image/png",
          "cache-control": "public, max-age=300",
        },
      })
    }

    return new NextResponse(Buffer.from(buf), {
      status: 200,
      headers: {
        "content-type": "image/png",
        "cache-control": "public, max-age=3600",
      },
    })
  } catch {
    return new NextResponse(TRANSPARENT_1X1_PNG, {
      status: 200,
      headers: {
        "content-type": "image/png",
        "cache-control": "public, max-age=120",
      },
    })
  }
}
