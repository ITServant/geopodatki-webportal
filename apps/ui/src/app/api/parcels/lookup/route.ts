import { getDeepOpnEligibility } from "@itservant/mod-cadastre"
import { NextResponse, type NextRequest } from "next/server"

import { enforceOpsApiKeyBurstLimit } from "@/lib/api-key-auth"
import { getGeoPool } from "@/lib/geo-db"
import {
  isUnconfirmedHouseLookup,
  lookupParcelByCoords,
  lookupParcelByKoSt,
  lookupParcelByStavba,
  type ParcelLookupResult,
} from "@/lib/gurs-wfs"
import { BoundedRateLimiter, getTrustedClientIp } from "@/lib/rate-limit"

const lookupRateLimiter = new BoundedRateLimiter(90, 60_000)

async function enrichLookupWithDeepOpn(
  result: ParcelLookupResult
): Promise<ParcelLookupResult> {
  const eid = result.parcel?.eid?.trim()
  if (!eid) {
    return { ...result, deepOpnStatus: "ineligible" }
  }
  const eligibility = await getDeepOpnEligibility(getGeoPool(), [eid])

  return {
    ...result,
    deepOpnStatus: eligibility.status,
  }
}

export async function GET(req: NextRequest) {
  const apiKeyBurstResp = await enforceOpsApiKeyBurstLimit(req)
  if (apiKeyBurstResp) return apiKeyBurstResp

  const clientIp = getTrustedClientIp(req.headers)
  if (!lookupRateLimiter.check(clientIp).allowed) {
    return NextResponse.json(
      { error: "Preveč poizvedb. Počakajte trenutek." },
      { status: 429 }
    )
  }

  const koParam = req.nextUrl.searchParams.get("ko")
  const stParam = req.nextUrl.searchParams.get("st")

  if (koParam && stParam) {
    const koId = Number(koParam)
    if (!Number.isSafeInteger(koId) || koId <= 0) {
      return NextResponse.json(
        { error: "Neveljavna številka katastrske občine." },
        { status: 400 }
      )
    }
    const result = await lookupParcelByKoSt(koId, stParam.trim())
    if (!result) {
      return NextResponse.json(
        { error: "Parcela ni bila najdena." },
        { status: 404 }
      )
    }

    return NextResponse.json(await enrichLookupWithDeepOpn(result), {
      headers: { "Cache-Control": "public, max-age=3600" },
    })
  }

  const stavbaEidParam = req.nextUrl.searchParams.get("stavbaEid")
  const stStavbeParam = req.nextUrl.searchParams.get("stStavbe")

  if (stavbaEidParam || (koParam && stStavbeParam)) {
    const koId = koParam ? Number(koParam) : null
    const result = await lookupParcelByStavba({
      stavbaEid: stavbaEidParam,
      koId: koId && Number.isSafeInteger(koId) ? koId : null,
      stStavbe: stStavbeParam,
    })
    if (!result) {
      return NextResponse.json(
        { error: "Parcela za izbrano stavbo ni bila najdena." },
        { status: 404 }
      )
    }

    return NextResponse.json(await enrichLookupWithDeepOpn(result), {
      headers: { "Cache-Control": "public, max-age=3600" },
    })
  }

  const latParam = req.nextUrl.searchParams.get("lat")
  const lonParam = req.nextUrl.searchParams.get("lon")
  const lat = Number(latParam)
  const lon = Number(lonParam)
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat === 0 ||
    lon === 0
  ) {
    return NextResponse.json(
      { error: "Podajte parameter ko+st ali lat+lon." },
      { status: 400 }
    )
  }

  const addressParam = req.nextUrl.searchParams.get("address")
  const streetParam = req.nextUrl.searchParams.get("street")
  const housenumberParam = req.nextUrl.searchParams.get("housenumber")
  const postalCodeParam = req.nextUrl.searchParams.get("postalCode")
  const isHouseParam = req.nextUrl.searchParams.get("isHouse")

  const result = await lookupParcelByCoords(lon, lat, {
    address: addressParam,
    street: streetParam,
    housenumber: housenumberParam,
    postalCode: postalCodeParam,
    isHouseAddress: isHouseParam === "1" || isHouseParam === "true",
  })
  if (!result) {
    return NextResponse.json(
      { error: "Na tej lokaciji ni bilo najdene parcele." },
      { status: 404 }
    )
  }

  if (isUnconfirmedHouseLookup(result)) {
    return NextResponse.json(result, {
      headers: { "Cache-Control": "public, max-age=300" },
    })
  }

  return NextResponse.json(await enrichLookupWithDeepOpn(result), {
    headers: { "Cache-Control": "public, max-age=3600" },
  })
}
