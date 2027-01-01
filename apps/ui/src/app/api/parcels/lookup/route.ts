import { getDeepOpnEligibility } from "@itservant/mod-cadastre"
import { NextResponse, type NextRequest } from "next/server"

import { withOpsApiKeyGuard } from "@/lib/api-key-auth"
import { getGeoPool } from "@/lib/geo-db"
import {
  isUnconfirmedHouseLookup,
  lookupParcelByCoords,
  lookupParcelByKoSt,
  lookupParcelByStavba,
  ringD96ToMultiPolygonWkt,
  type ParcelLookupResult,
} from "@/lib/gurs-wfs"
import { BoundedRateLimiter, getTrustedClientIp } from "@/lib/rate-limit"

const lookupRateLimiter = new BoundedRateLimiter(90, 60_000)

async function enrichLookupWithDeepOpn(
  result: ParcelLookupResult
): Promise<{ payload: ParcelLookupResult; cacheable: boolean }> {
  const eid = result.parcel?.eid?.trim()
  if (!eid) {
    return {
      payload: { ...result, deepOpnStatus: "ineligible" },
      cacheable: true,
    }
  }
  const geoPool = getGeoPool()
  const unionEids = Array.from(
    new Set(
      [
        eid,
        ...(result.linkedParcels ?? []).map((lp) => lp.eid?.trim() ?? ""),
      ].filter(Boolean)
    )
  )
  const parcelGeomWkt =
    result.parcelRingD96 && result.parcelRingD96.length >= 3
      ? { [eid]: ringD96ToMultiPolygonWkt(result.parcelRingD96) }
      : undefined

  const [eligibility, cachedDrsvRegimes] = await Promise.all([
    getDeepOpnEligibility(
      geoPool,
      [eid],
      parcelGeomWkt ? { parcelGeomWkt } : undefined
    ),
    (async () => {
      if (!geoPool || unionEids.length === 0) return null
      try {
        // Fast DB-only cache read (zero blocking external WFS/HTTP calls)
        const res = await geoPool.query<{
          service_layer_key: string
          hazard_domain: string
          label_sl: string
        }>(
          `SELECT service_layer_key, hazard_domain, label_sl
           FROM cadastre.drsv_hazards_cache
           WHERE parcel_eid = ANY($1::text[])
             AND expires_at > now()
             AND service_layer_key <> '__none__'`,
          [unionEids]
        )

        return res.rows
      } catch {
        return null
      }
    })(),
  ])

  let mergedRegimes = result.regimes
  if (cachedDrsvRegimes && cachedDrsvRegimes.length > 0) {
    const base = result.regimes ?? {
      evrdHeritage: [],
      roadCorridor: null,
      waterProtectionVvo: null,
      zgsForestZone: null,
      mkgpAgriClass: null,
      natura2000: false,
      floodHazard: null,
    }
    const vvoHit = cachedDrsvRegimes.find(
      (r) => r.hazard_domain === "water_protection"
    )
    const floodHit = cachedDrsvRegimes.find((r) => r.hazard_domain === "flood")
    const naturaHit = cachedDrsvRegimes.find(
      (r) => r.service_layer_key === "drsv_natura2000_5667"
    )
    const heritageLabels = cachedDrsvRegimes
      .filter((r) => r.hazard_domain === "heritage" && r.label_sl?.trim())
      .map((r) => r.label_sl.trim())

    mergedRegimes = {
      ...base,
      waterProtectionVvo: base.waterProtectionVvo ?? vvoHit?.label_sl ?? null,
      floodHazard: base.floodHazard ?? floodHit?.label_sl ?? null,
      natura2000: Boolean(base.natura2000 || naturaHit),
      evrdHeritage:
        base.evrdHeritage.length > 0
          ? base.evrdHeritage
          : Array.from(new Set(heritageLabels)).slice(0, 6),
    }
  }

  const hasGeomMissing = eligibility.perParcel.some((p) =>
    p.reasonCodes.includes("GEOM_MISSING")
  )
  const cacheable = eligibility.status !== "unknown" && !hasGeomMissing

  return {
    payload: {
      ...result,
      regimes: mergedRegimes,
      deepOpnStatus: eligibility.status,
    },
    cacheable,
  }
}

export async function GET(req: NextRequest) {
  return withOpsApiKeyGuard(req, async () => {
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

      const enriched = await enrichLookupWithDeepOpn(result)

      return NextResponse.json(enriched.payload, {
        headers: {
          "Cache-Control": enriched.cacheable
            ? "public, max-age=3600"
            : "private, no-store",
        },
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

      const enriched = await enrichLookupWithDeepOpn(result)

      return NextResponse.json(enriched.payload, {
        headers: {
          "Cache-Control": enriched.cacheable
            ? "public, max-age=3600"
            : "private, no-store",
        },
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

    const enriched = await enrichLookupWithDeepOpn(result)

    return NextResponse.json(enriched.payload, {
      headers: {
        "Cache-Control": enriched.cacheable
          ? "public, max-age=3600"
          : "private, no-store",
      },
    })
  })
}
