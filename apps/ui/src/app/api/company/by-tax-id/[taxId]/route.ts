import { NextResponse, type NextRequest } from "next/server"

import {
  companyLookupRateLimiter,
  lookupCompanyByTaxId,
  normalizeSlovenianTaxId,
} from "@/lib/company-lookup"
import { getTrustedClientIp } from "@/lib/rate-limit"

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ taxId: string }> }
) {
  const clientIp = getTrustedClientIp(req.headers)
  if (!companyLookupRateLimiter.check(clientIp).allowed) {
    return NextResponse.json(
      { error: "Preveč poizvedb. Počakajte minuto." },
      { status: 429 }
    )
  }

  const { taxId } = await context.params
  const normalized = normalizeSlovenianTaxId(taxId)
  if (!normalized) {
    return NextResponse.json(
      { error: "Davčna številka mora vsebovati natanko 8 števk." },
      { status: 400 }
    )
  }

  const company = await lookupCompanyByTaxId(normalized)
  if (!company) {
    return NextResponse.json(
      { error: "Podjetje s to davčno številko ni bilo najdeno." },
      { status: 404 }
    )
  }

  return NextResponse.json({ company })
}
