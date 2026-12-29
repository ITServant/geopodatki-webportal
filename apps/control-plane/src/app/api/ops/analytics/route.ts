import { NextResponse, type NextRequest } from "next/server"

import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { authErrorResponse } from "@/lib/ops-request"
import { fetchUmamiAnalyticsReport } from "@/lib/umami-client"

export async function GET(req: NextRequest) {
  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
  }

  const rangeParam = req.nextUrl.searchParams.get("range")
  const range: "7d" | "30d" = rangeParam === "7d" ? "7d" : "30d"
  const websiteId =
    process.env.UMAMI_WEBSITE_ID?.trim() ||
    process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID?.trim() ||
    "5a5cceec-8c12-495f-b3a8-d0e2c55c6d54"

  const report = await fetchUmamiAnalyticsReport(websiteId, { range })

  return NextResponse.json(report)
}
