import { NextResponse, type NextRequest } from "next/server"

import { companyLookupRateLimiter, searchCompanies } from "@/lib/company-lookup"
import { getTrustedClientIp } from "@/lib/rate-limit"

export async function GET(req: NextRequest) {
  const clientIp = getTrustedClientIp(req.headers)
  if (!companyLookupRateLimiter.check(clientIp).allowed) {
    return NextResponse.json(
      { error: "Preveč poizvedb. Počakajte minuto." },
      { status: 429 }
    )
  }

  const q = req.nextUrl.searchParams.get("q")?.trim() ?? ""
  if (q.length < 3 && !/^\d{8}$/.test(q)) {
    return NextResponse.json({ results: [] })
  }
  if (q.length > 120) {
    return NextResponse.json(
      { error: "Iskalni niz je predolg." },
      { status: 400 }
    )
  }

  try {
    const results = await searchCompanies(q)

    return NextResponse.json({ results })
  } catch (err) {
    console.error(
      "[company/search] DB lookup failed:",
      err instanceof Error ? err.message : "unknown"
    )

    return NextResponse.json(
      {
        error:
          "Register podjetij trenutno ni dosegljiv. Izpolnite podatke ročno spodaj.",
      },
      { status: 503 }
    )
  }
}
