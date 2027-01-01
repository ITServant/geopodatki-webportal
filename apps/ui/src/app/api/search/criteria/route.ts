import { PRIMER_PRIKAZA_PARCELS } from "@itservant/mod-cadastre"
import { NextResponse, type NextRequest } from "next/server"

import { withOpsApiKeyGuard } from "@/lib/api-key-auth"
import { getGeoPool } from "@/lib/geo-db"
import { BoundedRateLimiter, getTrustedClientIp } from "@/lib/rate-limit"

const criteriaLimiter = new BoundedRateLimiter(60, 60_000)

const NRP_LABEL_FALLBACK: Record<string, string> = {
  SS: "stanovanjske površine",
  SSse: "splošne stanovanjske površine",
  SK: "površine podeželskega naselja",
  CU: "osrednja območja centralnih dejavnosti",
  CD: "druga območja centralnih dejavnosti",
  K1: "najboljša kmetijska zemljišča",
  K2: "druga kmetijska zemljišča",
  GO: "gozdna zemljišča",
  G: "gozdna zemljišča",
  IG: "gospodarske cone",
  IK: "površine za industrijo",
}

export async function GET(req: NextRequest) {
  return withOpsApiKeyGuard(req, async () => {
    if (!criteriaLimiter.check(getTrustedClientIp(req.headers)).allowed) {
      return NextResponse.json(
        { results: [], error: "Preveč iskalnih zahtevkov. Počakajte minuto." },
        { status: 429 }
      )
    }
    const sp = req.nextUrl.searchParams
    const location = sp.get("location")?.trim() ?? ""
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

      if (location) {
        params.push(`%${location}%`)
        const idx = String(params.length)
        conditions.push(
          `(municipality ILIKE $${idx} OR ko_name ILIKE $${idx} OR ko_id::text ILIKE $${idx})`
        )
      }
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
          `EXISTS (SELECT 1 FROM cadastre.zoning_nrp z WHERE z.parcel_eid = parcel_public_view.eid AND z.nrp_code ILIKE $${String(params.length)} || '%')`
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
        nrp_code: string | null
        avg_slope_pct: number | null
      }>(
        `SELECT
         eid,
         ko_id,
         ko_name,
         parcel_number,
         municipality,
         area_official_m2,
         boundary_status,
         (
           SELECT z.nrp_code
           FROM cadastre.zoning_nrp z
           WHERE z.parcel_eid = parcel_public_view.eid
           ORDER BY z.area_pct DESC NULLS LAST
           LIMIT 1
         ) AS nrp_code,
         CASE
           WHEN slope_deg IS NOT NULL THEN ROUND((TAN(RADIANS(slope_deg)) * 100)::numeric, 1)::float8
           ELSE NULL
         END AS avg_slope_pct
       FROM cadastre.parcel_public_view
       WHERE ${conditions.join(" AND ")}
       ORDER BY area_official_m2 DESC
       LIMIT 30`,
        params
      )

      const enriched = res.rows.map((row) => ({
        ...row,
        nrp_label: row.nrp_code
          ? (NRP_LABEL_FALLBACK[row.nrp_code] ?? null)
          : null,
      }))

      return NextResponse.json({ results: enriched })
    }

    const normalizedLocation = location.toLowerCase()
    const normalizedNrp = nrpCode.toLowerCase()

    const filtered = PRIMER_PRIKAZA_PARCELS.filter((p) => {
      if (normalizedLocation) {
        const hay =
          `${p.municipality} ${p.koName} ${String(p.koId)}`.toLowerCase()
        if (!hay.includes(normalizedLocation)) {
          return false
        }
      }
      if (
        Number.isFinite(minArea) &&
        minArea > 0 &&
        p.areaOfficialM2 < minArea
      ) {
        return false
      }
      if (
        Number.isFinite(maxArea) &&
        maxArea > 0 &&
        p.areaOfficialM2 > maxArea
      ) {
        return false
      }
      if (boundaryStatus && p.boundaryStatus !== boundaryStatus) {
        return false
      }
      if (
        normalizedNrp &&
        p.nrpSplit.every((n) => !n.code.toLowerCase().startsWith(normalizedNrp))
      ) {
        return false
      }

      return true
    }).map((p) => {
      const primaryNrp = p.nrpSplit[0] ?? null

      return {
        eid: p.eid,
        ko_id: p.koId,
        ko_name: p.koName,
        parcel_number: p.parcelNumber,
        municipality: p.municipality,
        area_official_m2: p.areaOfficialM2,
        boundary_status: p.boundaryStatus,
        nrp_code: primaryNrp?.code ?? null,
        nrp_label: primaryNrp?.label ?? null,
        avg_slope_pct: p.koId === 1736 ? 2.4 : 8.5,
      }
    })

    return NextResponse.json({ results: filtered })
  })
}
