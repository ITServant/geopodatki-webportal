import {
  PRIMER_PRIKAZA_PARCELS,
  type InscribedRectResult,
  type SummaryPdfBonitetaRow,
  type SummaryPdfBuildingRow,
  type SummaryPdfDejanskaRabaRow,
  type SummaryPdfLinkedParcel,
  type SummaryPdfNrpRow,
  type SummaryPdfUtilityRow,
} from "@itservant/mod-cadastre"
import { cache } from "react"

import { getGeoPool } from "./geo-db"
import { lookupParcelByKoSt, type ParcelLookupResult } from "./gurs-wfs"

export interface AddressSuggestion {
  source: "gurs" | "photon"
  kind?: "house" | "street" | "settlement" | "parcel"
  street?: string | null
  housenumber?: string | null
  eid: string | null
  koId: number | null
  koName: string | null
  parcelNumber: string | null
  addressLabel: string
  centroid: [number, number] | null
}

export type FreeParcelSummaryResult =
  | { kind: "redirect"; newKoId: number; newParcelNumber: string }
  | {
      kind: "found"
      eid: string
      koId: number
      koName: string
      parcelNumber: string
      municipality: string
      areaOfficialM2: number
      areaGeomM2: number
      areaDeltaPct: number
      boundaryStatus: "UREJENA" | "NEUREJENA" | "DELNO_UREJENA" | "UNKNOWN"
      centroidD96X: number
      centroidD96Y: number
      existingFz: number | null
      elevM: number | null
      slopeDeg: number | null
      aspect: string | null
      nrpSplit: SummaryPdfNrpRow[]
      utilities: SummaryPdfUtilityRow[]
      cacheTag: string
      dejanskaRaba?: SummaryPdfDejanskaRabaRow[]
      buildings?: SummaryPdfBuildingRow[]
      bonitete?: SummaryPdfBonitetaRow[]
      inscribedRect?: InscribedRectResult | null
      linkedParcels?: SummaryPdfLinkedParcel[]
      parcelRingD96?: [number, number][]
      buildingRingsD96?: [number, number][][]
    }

const SUMMARY_CACHE_TTL_MS = 60 * 60 * 1000
const summaryCache = new Map<
  string,
  { expiresAt: number; value: FreeParcelSummaryResult }
>()

export async function searchAddressSuggestions(
  query: string,
  limit = 8
): Promise<AddressSuggestion[]> {
  const clean = query.trim()
  if (!clean) return []

  const pool = getGeoPool()
  if (pool) {
    try {
      const res = await pool.query<{
        eid: string
        ko_id: number
        ko_name: string | null
        parcel_number: string
        search_text: string
        centroid_x: number | null
        centroid_y: number | null
      }>(
        `SELECT
           a.parcel_eid AS eid,
           a.ko_id,
           p.ko_name,
           a.parcel_number,
           a.search_text,
           ST_X(a.centroid) AS centroid_x,
           ST_Y(a.centroid) AS centroid_y
         FROM cadastre.address_search a
         LEFT JOIN cadastre.parcels p ON p.eid = a.parcel_eid
         WHERE a.search_normalized % public.sl_unaccent($1)
            OR a.search_normalized ILIKE '%' || public.sl_unaccent($1) || '%'
         ORDER BY similarity(a.search_normalized, public.sl_unaccent($1)) DESC
         LIMIT $2`,
        [clean, limit]
      )

      return res.rows.map((r) => ({
        source: "gurs" as const,
        eid: r.eid,
        koId: r.ko_id,
        koName: r.ko_name,
        parcelNumber: r.parcel_number,
        addressLabel: r.search_text,
        centroid:
          r.centroid_x !== null && r.centroid_y !== null
            ? [r.centroid_x, r.centroid_y]
            : null,
      }))
    } catch {
      // Fallback to offline sample fixtures when Geo DB is unreachable or times out
    }
  }

  const lower = clean.toLowerCase()

  return PRIMER_PRIKAZA_PARCELS.filter(
    (p) =>
      p.koName.toLowerCase().includes(lower) ||
      p.municipality.toLowerCase().includes(lower) ||
      p.parcelNumber.toLowerCase().includes(lower) ||
      String(p.koId).includes(lower)
  )
    .slice(0, limit)
    .map((p) => ({
      source: "gurs" as const,
      eid: p.eid,
      koId: p.koId,
      koName: p.koName,
      parcelNumber: p.parcelNumber,
      addressLabel: `${p.parcelNumber}, k.o. ${p.koName} (${String(p.koId)}), ${p.municipality}`,
      centroid: p.centroidD96TM,
    }))
}

function mapLookupToSummary(live: ParcelLookupResult): FreeParcelSummaryResult {
  const areaGeomM2 = live.totalAreaGeomM2 || live.parcel.areaOfficialM2
  const areaDeltaPct =
    live.parcel.areaOfficialM2 > 0
      ? ((areaGeomM2 - live.parcel.areaOfficialM2) /
          live.parcel.areaOfficialM2) *
        100
      : 0

  return {
    kind: "found",
    eid: live.parcel.eid,
    koId: live.parcel.koId,
    koName: live.parcel.koName,
    parcelNumber: live.parcel.parcelNumber,
    municipality: live.parcel.municipality,
    areaOfficialM2: live.parcel.areaOfficialM2,
    areaGeomM2,
    areaDeltaPct,
    boundaryStatus: live.parcel.boundaryStatus,
    centroidD96X: live.parcel.centroidD96TM[0],
    centroidD96Y: live.parcel.centroidD96TM[1],
    existingFz: live.existingFzPct !== null ? live.existingFzPct / 100 : null,
    elevM: live.terrain.elevM,
    slopeDeg: live.terrain.slopeDeg,
    aspect: live.terrain.aspect,
    nrpSplit: live.parcel.nrpSplit,
    utilities: live.utilities,
    dejanskaRaba: live.dejanskaRaba,
    buildings: live.buildings,
    bonitete: live.bonitete,
    inscribedRect: live.inscribedRect,
    linkedParcels: live.linkedParcels.map((lp) => ({
      parcelNumber: lp.parcelNumber,
      areaOfficialM2: lp.areaOfficialM2,
      ringD96: lp.ringD96,
    })),
    parcelRingD96: live.parcelRingD96,
    buildingRingsD96: live.buildingRingsD96,
    cacheTag: `parcel:${live.parcel.eid}`,
  }
}

async function queryEnrichmentCacheSafe(
  pool: NonNullable<ReturnType<typeof getGeoPool>>,
  eid: string
): Promise<ParcelLookupResult | null> {
  try {
    const res = await pool.query<{ payload: ParcelLookupResult }>(
      `SELECT payload
       FROM cadastre.parcel_enrichment_cache
       WHERE parcel_eid = $1
       LIMIT 1`,
      [eid]
    )

    return res.rows[0]?.payload ?? null
  } catch {
    return null
  }
}

async function fetchFreeParcelSummaryUncached(
  koId: number,
  parcelNumber: string
): Promise<FreeParcelSummaryResult | null> {
  const normalizedParcel = parcelNumber.includes("/")
    ? parcelNumber
    : parcelNumber.replaceAll("-", "/")

  const cacheKey = `${String(koId)}:${normalizedParcel}`
  const memHit = summaryCache.get(cacheKey)
  if (memHit && memHit.expiresAt > Date.now()) {
    return memHit.value
  }

  const pool = getGeoPool()
  if (pool) {
    try {
      const redirectRes = await pool.query<{
        new_ko_id: number
        new_parcel_number: string
      }>(
        `SELECT new_ko_id, new_parcel_number
         FROM cadastre_meta.parcel_redirect
         WHERE old_ko_id = $1 AND old_parcel_number = $2
         ORDER BY valid_from DESC
         LIMIT 1`,
        [koId, normalizedParcel]
      )
      const redirectRow = redirectRes.rows[0]
      if (redirectRow) {
        const redir: FreeParcelSummaryResult = {
          kind: "redirect",
          newKoId: redirectRow.new_ko_id,
          newParcelNumber: redirectRow.new_parcel_number,
        }
        summaryCache.set(cacheKey, {
          expiresAt: Date.now() + SUMMARY_CACHE_TTL_MS,
          value: redir,
        })

        return redir
      }

      const parcelRes = await pool.query<{
        eid: string
        ko_id: number
        ko_name: string
        parcel_number: string
        municipality: string
        area_official_m2: number
        area_geom_m2: number
        boundary_status:
          | "UREJENA"
          | "NEUREJENA"
          | "DELNO_UREJENA"
          | "UNKNOWN"
          | null
        centroid_d96_x: number
        centroid_d96_y: number
        existing_fz: number | null
        elev_m: number | null
        slope_deg: number | null
      }>(
        `SELECT
           eid, ko_id, ko_name, parcel_number, municipality,
           area_official_m2, area_geom_m2, boundary_status,
           centroid_d96_x, centroid_d96_y, existing_fz, elev_m, slope_deg
         FROM cadastre.parcel_public_view
         WHERE ko_id = $1 AND parcel_number = $2
         LIMIT 1`,
        [koId, normalizedParcel]
      )

      const p = parcelRes.rows[0]
      if (p) {
        const [nrpRes, utilRes, geomRes, cachedEnrich] = await Promise.all([
          pool.query<{
            nrp_code: string
            nrp_label: string
            share_pct: number
          }>(
            `SELECT nrp_code, nrp_label, share_pct
             FROM cadastre.zoning_nrp
             WHERE parcel_eid = $1
             ORDER BY share_pct DESC`,
            [p.eid]
          ),
          pool.query<{
            kind: string
            nearest_distance_m: number | null
            operator: string | null
          }>(
            `SELECT kind, nearest_distance_m, operator
             FROM cadastre.parcel_utility_proximity
             WHERE parcel_eid = $1 AND opuscenost = false
             ORDER BY nearest_distance_m ASC NULLS LAST`,
            [p.eid]
          ),
          pool.query<{
            max_inscribed_rect_w_m: number | null
            max_inscribed_rect_h_m: number | null
            max_inscribed_rect_area_m2: number | null
            rect_fill_pct: number | null
            elongation: number | null
            orientation_deg: number | null
          }>(
            `SELECT max_inscribed_rect_w_m, max_inscribed_rect_h_m,
                    max_inscribed_rect_area_m2, rect_fill_pct,
                    elongation, orientation_deg
             FROM cadastre.parcel_geometry
             WHERE parcel_eid = $1
             LIMIT 1`,
            [p.eid]
          ),
          queryEnrichmentCacheSafe(pool, p.eid),
        ])

        if (cachedEnrich) {
          const summaryFromCache = mapLookupToSummary(cachedEnrich)
          summaryCache.set(cacheKey, {
            expiresAt: Date.now() + SUMMARY_CACHE_TTL_MS,
            value: summaryFromCache,
          })

          return summaryFromCache
        }

        const gRow = geomRes.rows[0]
        const inscribedRect: InscribedRectResult | null =
          gRow &&
          gRow.max_inscribed_rect_w_m !== null &&
          gRow.max_inscribed_rect_h_m !== null &&
          gRow.max_inscribed_rect_area_m2 !== null
            ? {
                polygon4326: [],
                polygonD96: [],
                widthM: gRow.max_inscribed_rect_w_m,
                heightM: gRow.max_inscribed_rect_h_m,
                areaM2: gRow.max_inscribed_rect_area_m2,
                rectFillPct: gRow.rect_fill_pct ?? 0,
                elongation: gRow.elongation ?? 1,
                orientationDeg: gRow.orientation_deg ?? 0,
              }
            : null

        const areaDeltaPct =
          p.area_official_m2 > 0
            ? ((p.area_geom_m2 - p.area_official_m2) / p.area_official_m2) * 100
            : 0

        const dbSummary: FreeParcelSummaryResult = {
          kind: "found",
          eid: p.eid,
          koId: p.ko_id,
          koName: p.ko_name,
          parcelNumber: p.parcel_number,
          municipality: p.municipality,
          areaOfficialM2: p.area_official_m2,
          areaGeomM2: p.area_geom_m2,
          areaDeltaPct,
          boundaryStatus: p.boundary_status ?? "UNKNOWN",
          centroidD96X: p.centroid_d96_x,
          centroidD96Y: p.centroid_d96_y,
          existingFz: p.existing_fz,
          elevM: p.elev_m,
          slopeDeg: p.slope_deg,
          aspect: null,
          nrpSplit: nrpRes.rows.map((r) => ({
            code: r.nrp_code,
            label: r.nrp_label,
            pct: r.share_pct,
          })),
          utilities: utilRes.rows.map((u) => ({
            kind: u.kind,
            nearestDistanceM: u.nearest_distance_m,
            operator: u.operator,
          })),
          inscribedRect,
          cacheTag: `parcel:${p.eid}`,
        }
        summaryCache.set(cacheKey, {
          expiresAt: Date.now() + SUMMARY_CACHE_TTL_MS,
          value: dbSummary,
        })

        return dbSummary
      }
    } catch {
      // Fallback to offline sample fixtures / live WFS when Geo DB is unreachable or misses
    }
  }

  const fixture = PRIMER_PRIKAZA_PARCELS.find(
    (item) =>
      item.koId === koId &&
      (item.parcelNumber === parcelNumber ||
        item.parcelNumber === normalizedParcel)
  )
  if (fixture) {
    const fixtureResult: FreeParcelSummaryResult = {
      kind: "found",
      eid: fixture.eid,
      koId: fixture.koId,
      koName: fixture.koName,
      parcelNumber: normalizedParcel,
      municipality: fixture.municipality,
      areaOfficialM2: fixture.areaOfficialM2,
      areaGeomM2: fixture.areaOfficialM2,
      areaDeltaPct: 0,
      boundaryStatus: fixture.boundaryStatus,
      centroidD96X: fixture.centroidD96TM[0],
      centroidD96Y: fixture.centroidD96TM[1],
      existingFz: 0.24,
      elevM: 298,
      slopeDeg: 1.4,
      aspect: "J",
      nrpSplit: fixture.nrpSplit.map((n) => ({
        code: n.code,
        label: n.label,
        pct: n.pct,
      })),
      utilities: [
        { kind: "cesta", nearestDistanceM: 4, operator: "Občina" },
        { kind: "vodovod", nearestDistanceM: 6, operator: "Javni vodovod" },
      ],
      cacheTag: `parcel:${fixture.eid}`,
    }
    summaryCache.set(cacheKey, {
      expiresAt: Date.now() + SUMMARY_CACHE_TTL_MS,
      value: fixtureResult,
    })

    return fixtureResult
  }

  const live = await lookupParcelByKoSt(koId, normalizedParcel)
  if (!live) return null

  const mapped = mapLookupToSummary(live)
  summaryCache.set(cacheKey, {
    expiresAt: Date.now() + SUMMARY_CACHE_TTL_MS,
    value: mapped,
  })

  return mapped
}

export const getFreeParcelSummary = cache(fetchFreeParcelSummaryUncached)
