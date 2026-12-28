import {
  resolveDeepOpnForParcel,
  resolveDrsvAndMkHazards,
  type DrsvHazardItem,
  type OpnDecreeArticleItem,
} from "@itservant/mod-cadastre"

import type { GeoParcelFound } from "./analiza-export-gate"
import { getGeoPool } from "./geo-db"
import { loadParcelJ3aJ2Extras, type ParcelJ3aJ2Extras } from "./parcel-j3a-j2"

type OpnParamScalar = string | number | null

export interface ParcelSpatialExtras {
  drsvHazards: DrsvHazardItem[]
  opnArticles: OpnDecreeArticleItem[]
  opnEupCode: string | null
  opnEupName: string | null
  opnActRef: string | null
  uradniListRef: string | null
  isCityMunicipality: boolean
  hasDeepOpnCoverage: boolean
  deepOpnCoveredParcels: string[]
  deepOpnUncoveredParcels: string[]
  seismicZone: null | {
    pgaG: number
    labelSl: string
    severityRank: number
  }
  opnParameters: null | {
    fzMax?: OpnParamScalar
    fiMax?: OpnParamScalar
    heightMax?: string | null
    setbackMinM?: OpnParamScalar
  }
  j3aJ2?: ParcelJ3aJ2Extras
}

function readScalarParam(value: unknown): OpnParamScalar {
  return typeof value === "number" || typeof value === "string" ? value : null
}

function extractOpnParameters(
  articles: OpnDecreeArticleItem[]
): ParcelSpatialExtras["opnParameters"] {
  let fzMax: OpnParamScalar = null
  let fiMax: OpnParamScalar = null
  let heightMax: string | null = null
  let setbackMinM: OpnParamScalar = null

  for (const art of articles) {
    const p = art.parameters as Record<string, unknown> | undefined
    if (!p) continue
    if (fzMax === null && p.fzMax !== undefined && p.fzMax !== null) {
      fzMax = readScalarParam(p.fzMax)
    }
    if (fiMax === null && p.fiMax !== undefined && p.fiMax !== null) {
      fiMax = readScalarParam(p.fiMax)
    }
    if (heightMax === null && typeof p.heightMax === "string") {
      heightMax = p.heightMax
    }
    if (
      setbackMinM === null &&
      p.setbackMinM !== undefined &&
      p.setbackMinM !== null
    ) {
      setbackMinM = readScalarParam(p.setbackMinM)
    }
  }

  if (
    fzMax === null &&
    fiMax === null &&
    heightMax === null &&
    setbackMinM === null
  ) {
    return null
  }

  return { fzMax, fiMax, heightMax, setbackMinM }
}

export async function loadParcelSpatialExtras(
  summary: GeoParcelFound
): Promise<ParcelSpatialExtras> {
  const geoPool = getGeoPool()
  const centroidD96TM: [number, number] = [
    summary.centroidD96X,
    summary.centroidD96Y,
  ]
  const nrpCodes = summary.nrpSplit.map((n) => n.code).filter(Boolean)

  const geoSql = geoPool
    ? {
        query: <T = Record<string, unknown>>(
          text: string,
          params?: unknown[]
        ) => geoPool.query(text, params) as unknown as Promise<{ rows: T[] }>,
      }
    : null

  const [drsvResult, opnResult, seismicResult, j3aJ2Result] = await Promise.all(
    [
      (async () => {
        if (
          !geoSql ||
          !summary.parcelRingD96 ||
          summary.parcelRingD96.length < 3
        ) {
          return null
        }
        try {
          const rings =
            summary.linkedParcels && summary.linkedParcels.length > 1
              ? summary.linkedParcels
                  .map((lp) => lp.ringD96)
                  .filter(
                    (r): r is [number, number][] =>
                      Array.isArray(r) && r.length >= 3
                  )
              : [summary.parcelRingD96]
          const results = await Promise.all(
            rings.map((ring) =>
              resolveDrsvAndMkHazards({
                geoSql,
                parcelEid: summary.eid,
                parcelAreaM2: summary.areaOfficialM2,
                parcelRingD96: ring,
                centroidD96TM,
              })
            )
          )
          const first = results[0]
          if (!first) return null
          const deduped = new Map<string, DrsvHazardItem>()
          for (const res of results) {
            for (const item of res.items) {
              const key = `${item.domain}:${item.serviceLayerKey}:${item.labelSl}`
              if (!deduped.has(key)) deduped.set(key, item)
            }
          }

          return {
            ...first,
            items: Array.from(deduped.values()),
          }
        } catch {
          return null
        }
      })(),
      (async () => {
        try {
          const parcelNumbers =
            summary.linkedParcels && summary.linkedParcels.length > 0
              ? summary.linkedParcels
                  .map((lp) => lp.parcelNumber)
                  .filter(Boolean)
              : [summary.parcelNumber]

          return await resolveDeepOpnForParcel({
            geoSql,
            municipality: summary.municipality,
            centroidD96TM,
            nrpCodes,
            koId: summary.koId,
            parcelEids: [summary.eid],
            parcelNumbers,
          })
        } catch {
          return null
        }
      })(),
      (async () => {
        if (!geoSql) return null
        try {
          const res = await geoSql.query<{
            pga_g: number
            label_sl: string
            severity_rank: number
          }>(
            `SELECT pga_g, label_sl, severity_rank
           FROM cadastre.arso_seismic
           WHERE ST_Intersects(geom, ST_SetSRID(ST_Point($1, $2), 3794))
           ORDER BY severity_rank DESC, pga_g DESC
           LIMIT 1`,
            centroidD96TM
          )
          const row = res.rows[0]
          if (!row || !Number.isFinite(Number(row.pga_g))) return null

          return {
            pgaG: Number(row.pga_g),
            labelSl: row.label_sl,
            severityRank: Number(row.severity_rank) || 1,
          }
        } catch {
          return null
        }
      })(),
      loadParcelJ3aJ2Extras(summary),
    ]
  )

  const opnArticles = opnResult?.decreeArticles ?? []

  return {
    drsvHazards: drsvResult?.items ?? [],
    opnArticles,
    opnEupCode: opnResult?.eupCode ?? null,
    opnEupName: opnResult?.eupName ?? null,
    opnActRef: opnResult?.opnActRef ?? null,
    uradniListRef: opnResult?.uradniListRef ?? null,
    isCityMunicipality: opnResult?.isCityMunicipality ?? false,
    hasDeepOpnCoverage: opnResult?.hasDeepOpnCoverage ?? false,
    deepOpnCoveredParcels: opnResult?.coveredParcelNumbers ?? [],
    deepOpnUncoveredParcels: opnResult?.uncoveredParcelNumbers ?? [],
    seismicZone: seismicResult,
    opnParameters: extractOpnParameters(opnArticles),
    j3aJ2: j3aJ2Result,
  }
}
