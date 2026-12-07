import { NextResponse } from "next/server"

export const dynamic = "force-dynamic"

export function GET() {
  const now = new Date()

  return NextResponse.json(
    {
      status: "ok",
      service: "control-plane",
      timestamp: now.toISOString(),
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  )
}
