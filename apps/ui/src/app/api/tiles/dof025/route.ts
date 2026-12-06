import type { NextRequest } from "next/server"

const BBOX_RE =
  /^-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?$/

export async function GET(req: NextRequest) {
  const bbox = req.nextUrl.searchParams.get("bbox")?.trim() ?? ""
  if (!BBOX_RE.test(bbox)) {
    return new Response("Neveljaven parameter bbox.", { status: 400 })
  }

  const upstreamUrl =
    `https://ipi.eprostor.gov.si/wms-si-gurs-dts/wms` +
    `?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=SI.GURS.ZPD:DOF025` +
    `&STYLES=&FORMAT=image/jpeg&CRS=EPSG:3857&WIDTH=256&HEIGHT=256&BBOX=${encodeURIComponent(bbox)}`

  try {
    const res = await fetch(upstreamUrl, {
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) {
      return new Response(null, { status: 204 })
    }

    return new Response(res.body, {
      status: 200,
      headers: {
        "content-type": res.headers.get("content-type") ?? "image/jpeg",
        "cache-control": "public, max-age=86400",
      },
    })
  } catch {
    return new Response(null, { status: 204 })
  }
}
