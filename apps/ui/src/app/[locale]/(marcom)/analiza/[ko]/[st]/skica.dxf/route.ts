import { NextResponse, type NextRequest } from "next/server"

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ ko: string; st: string }> }
) {
  const { ko, st } = await context.params

  return NextResponse.json(
    {
      error: "Plačilo je potrebno za prenos DXF (EPSG:3794).",
      checkoutUrl: `/cenik/zasebniki?sku=dxf_only&ko=${encodeURIComponent(ko)}&st=${encodeURIComponent(st)}`,
      redirectFrom: req.nextUrl.pathname,
    },
    { status: 402 }
  )
}
