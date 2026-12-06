import { NextResponse, type NextRequest } from "next/server"

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ ko: string; st: string }> }
) {
  const { ko, st } = await context.params

  return NextResponse.json(
    {
      error: "Plačilo je potrebno za prenos poročila (PDF).",
      checkoutUrl: `/cenik/zasebniki?sku=pdf_report&ko=${encodeURIComponent(ko)}&st=${encodeURIComponent(st)}`,
      redirectFrom: req.nextUrl.pathname,
    },
    { status: 402 }
  )
}
