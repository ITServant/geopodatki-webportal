import { NextResponse, type NextRequest } from "next/server"

import { fetchParcelsInViewport } from "@/lib/gurs-wfs"

export async function GET(req: NextRequest) {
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

  const features = await fetchParcelsInViewport(minLon, minLat, maxLon, maxLat)

  return NextResponse.json(
    { type: "FeatureCollection", features },
    { headers: { "Cache-Control": "public, max-age=1800" } }
  )
}
