import { PRIMER_PRIKAZA_PARCELS } from "@itservant/mod-cadastre"
import { NextResponse, type NextRequest } from "next/server"

import { getGeoPool } from "@/lib/geo-db"
import { BoundedRateLimiter, getTrustedClientIp } from "@/lib/rate-limit"

const criteriaLimiter = new BoundedRateLimiter(60, 60_000)

export async function GET(req: NextRequest) {
  if (!criteriaLimiter.check(getTrustedClientIp(req.headers)).allowed) {
    return NextResponse.json(
      { results: [], error: "Preveč iskalnih zahtevkov. Počakajte minuto." },
      { status: 429 }
    )
  }
  const sp = req.nextUrl.searchParams
  const nrpCode = sp.get("nrp")?.trim() ?? ""
  const boundaryStatus = sp.get("meja")?.trim() ?? ""
  const minArea = Number(sp.get("minArea") ?? "0")
  const maxArea = Number(sp.get("maxArea") ?? "0")
  const maxSlope = Number(sp.get("maxSlope") ?? "0")
  const minRectW = Number(sp.get("minRectW") ?? "0")

  const pool = getGeoPool()
  if (pool) {
    const conditions: string[] = ["1=1"]
    const params: unknown[] = []

    if (Number.isFinite(minArea) && minArea > 0) {
      params.push(minArea)
      conditions.push(`area_official_m2 >= $${String(params.length)}`)
    }
    if (Number.isFinite(maxArea) && maxArea > 0) {
      params.push(maxArea)
      conditions.push(`area_official_m2 <= $${String(params.length)}`)
    }
    if (boundaryStatus) {
      params.push(boundaryStatus)
      conditions.push(`boundary_status = $${String(params.length)}`)
    }
    if (Number.isFinite(maxSlope) && maxSlope > 0) {
      params.push(maxSlope)
      conditions.push(`slope_deg <= $${String(params.length)}`)
    }
    if (Number.isFinite(minRectW) && minRectW > 0) {
      params.push(minRectW)
      conditions.push(`max_inscribed_rect_w_m >= $${String(params.length)}`)
    }
    if (nrpCode) {
      params.push(nrpCode)
      conditions.push(
        `EXISTS (SELECT 1 FROM cadastre.zoning_nrp z WHERE z.parcel_eid = parcel_public_view.eid AND z.nrp_code = $${String(params.length)})`
      )
    }

    const res = await pool.query<{
      eid: string
      ko_id: number
      ko_name: string
      parcel_number: string
      municipality: string
      area_official_m2: number
      boundary_status: string | null
    }>(
      `SELECT eid, ko_id, ko_name, parcel_number, municipality, area_official_m2, boundary_status
       FROM cadastre.parcel_public_view
       WHERE ${conditions.join(" AND ")}
       ORDER BY area_official_m2 DESC
       LIMIT 30`,
      params
    )

    return NextResponse.json({ results: res.rows })
  }

  const filtered = PRIMER_PRIKAZA_PARCELS.filter((p) => {
    if (Number.isFinite(minArea) && minArea > 0 && p.areaOfficialM2 < minArea) {
      return false
    }
    if (Number.isFinite(maxArea) && maxArea > 0 && p.areaOfficialM2 > maxArea) {
      return false
    }
    if (boundaryStatus && p.boundaryStatus !== boundaryStatus) {
      return false
    }
    if (nrpCode && p.nrpSplit.every((n) => n.code !== nrpCode)) {
      return false
    }

    return true
  }).map((p) => ({
    eid: p.eid,
    ko_id: p.koId,
    ko_name: p.koName,
    parcel_number: p.parcelNumber,
    municipality: p.municipality,
    area_official_m2: p.areaOfficialM2,
    boundary_status: p.boundaryStatus,
  }))

  return NextResponse.json({ results: filtered })
}
