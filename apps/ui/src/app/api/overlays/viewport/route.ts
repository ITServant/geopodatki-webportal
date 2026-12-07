import { NextResponse, type NextRequest } from "next/server"

import { fetchOverlaysInViewport } from "@/lib/gurs-wfs"
import { BoundedRateLimiter, getTrustedClientIp } from "@/lib/rate-limit"

const overlayLimiter = new BoundedRateLimiter(90, 60_000)

export async function GET(req: NextRequest) {
  if (!overlayLimiter.check(getTrustedClientIp(req.headers)).allowed) {
    return NextResponse.json(
      { type: "FeatureCollection", features: [], error: "Preveč poizvedb." },
      { status: 429 }
    )
  }

  const modeParam = req.nextUrl.searchParams.get("mode")

  if (modeParam !== "namenska" && modeParam !== "omejitve") {
    return NextResponse.json(
      { type: "FeatureCollection", features: [] },
      { status: 400 }
    )
  }

  const bboxParam = req.nextUrl.searchParams.get("bbox")
  if (!bboxParam) {
    return NextResponse.json(
      { type: "FeatureCollection", features: [] },
      { status: 400 }
    )
  }

  const parts = bboxParam.split(",").map(Number)
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
    return NextResponse.json(
      { type: "FeatureCollection", features: [] },
      { status: 400 }
    )
  }

  const [minLon, minLat, maxLon, maxLat] = parts as [
    number,
    number,
    number,
    number,
  ]

  const features = await fetchOverlaysInViewport(
    modeParam,
    minLon,
    minLat,
    maxLon,
    maxLat
  )

  return NextResponse.json(
    { type: "FeatureCollection", features },
    { headers: { "Cache-Control": "public, max-age=1800" } }
  )
}
