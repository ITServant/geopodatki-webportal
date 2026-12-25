import {
  buildLegalizationPrecheck,
  buildSubjectKey,
  type LegalizationPrecheckBuildingInput,
  type ProtectionRegimeRecord,
  type ProtectionRegimeSeverity,
  type ProtectionRegimeSource,
} from "@itservant/mod-cadastre"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { getGeoPool, type GeoQueryClient } from "@/lib/geo-db"
import { GZ1C_LEGISLATIVE_STATUS_NOTICE_SL } from "@/lib/gz1c-notice"
import { getTrustedClientIp } from "@/lib/rate-limit"

export const dynamic = "force-dynamic"

const PRECHECK_TIMEOUT_MS = 2500
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000
const RATE_LIMIT_MAX_REQUESTS = 30
const MAX_RATE_LIMIT_BUCKETS = 5000

const ipRequests = new Map<string, number[]>()

function isRateLimited(ip: string): boolean {
  const now = Date.now()
  const windowStart = now - RATE_LIMIT_WINDOW_MS
  const recent = (ipRequests.get(ip) ?? []).filter((ts) => ts > windowStart)

  if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
    ipRequests.set(ip, recent)

    return true
  }

  recent.push(now)
  if (!ipRequests.has(ip) && ipRequests.size >= MAX_RATE_LIMIT_BUCKETS) {
    const oldestIp = ipRequests.keys().next().value
    if (oldestIp !== undefined) ipRequests.delete(oldestIp)
  }
  ipRequests.set(ip, recent)

  return false
}

const PrecheckQuerySchema = z.object({
  koId: z.coerce.number().int().positive().max(99999),
  parcelNumber: z
    .string()
    .trim()
    .min(1)
    .max(32)
    .regex(/^[0-9A-Za-z/-]+$/),
  era: z
    .enum(["pre_1995", "1995_2005", "2006_2017", "post_2017", "unknown"])
    .optional(),
  finished: z.enum(["true", "false"]).optional(),
  inspectionActive: z.enum(["true", "false"]).optional(),
})

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error("PRECHECK_DB_TIMEOUT"))
        }, ms)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

async function queryParcelCore(
  pool: GeoQueryClient,
  koId: number,
  parcelNumber: string
) {
  const res = await pool.query<{
    eid: string
    ko_id: number
    ko_name: string | null
    parcel_number: string
    municipality: string | null
    area_official_m2: number | null
  }>(
    `SELECT eid, ko_id, ko_name, parcel_number, municipality,
            COALESCE(
              area_official_m2,
              CASE WHEN geom IS NOT NULL THEN ROUND(ST_Area(geom))::double precision ELSE NULL END
            ) AS area_official_m2
     FROM cadastre.parcels
     WHERE ko_id = $1 AND parcel_number = $2
     LIMIT 1`,
    [koId, parcelNumber]
  )

  return res.rows[0] ?? null
}

async function queryBuildingsForParcel(
  pool: GeoQueryClient,
  parcelEid: string,
  koId: number,
  parcelNumber: string
): Promise<LegalizationPrecheckBuildingInput[]> {
  try {
    const res = await pool.query<{
      stavba_eid: string
      building_number: string | null
      year_built: number | null
      floors: number | null
      footprint_area_m2: number | null
      parts_count: number
    }>(
      `WITH matched AS (
         SELECT DISTINCT b.stavba_eid, b.building_number, b.year_built,
                b.floors_above_ground AS floors,
                COALESCE(
                  b.footprint_area_m2,
                  CASE WHEN b.geom IS NOT NULL THEN ROUND(ST_Area(b.geom))::double precision ELSE NULL END
                ) AS footprint_area_m2
         FROM cadastre.buildings b
         LEFT JOIN cadastre.building_parcels bp
           ON bp.stavba_eid = b.stavba_eid
         WHERE b.parcel_eid = $1
            OR bp.parcel_eid = $1
            OR (bp.ko_id = $2 AND bp.parcel_number = $3)
       )
       SELECT m.stavba_eid, m.building_number, m.year_built, m.floors, m.footprint_area_m2,
              COALESCE(
                (SELECT count(*)::int FROM cadastre.deli_stavb d WHERE d.stavba_eid = m.stavba_eid),
                0
              ) AS parts_count
       FROM matched m
       ORDER BY m.building_number NULLS LAST, m.stavba_eid
       LIMIT 25`,
      [parcelEid, koId, parcelNumber]
    )

    return res.rows.map((r) => ({
      stavbaEid: String(r.stavba_eid),
      stStavbe: r.building_number ? String(r.building_number) : null,
      yearBuilt:
        r.year_built !== null && Number.isFinite(Number(r.year_built))
          ? Number(r.year_built)
          : null,
      floors:
        r.floors !== null && Number.isFinite(Number(r.floors))
          ? Number(r.floors)
          : null,
      footprintAreaM2:
        r.footprint_area_m2 !== null &&
        Number.isFinite(Number(r.footprint_area_m2))
          ? Number(r.footprint_area_m2)
          : null,
      partsCount: Number(r.parts_count) || 0,
      registeredInKn: true,
    }))
  } catch {
    return []
  }
}

async function queryProtectionRegimes(
  pool: GeoQueryClient,
  subjectKey: string
): Promise<ProtectionRegimeRecord[]> {
  try {
    const res = await pool.query<{
      id: string
      source: ProtectionRegimeSource
      kind: string
      tier: string | null
      esd_id: string | null
      name_sl: string
      legal_ref: string | null
      severity: ProtectionRegimeSeverity
      as_of: string
    }>(
      `SELECT id, source, kind, tier, esd_id, name_sl, legal_ref, severity, as_of::text AS as_of
       FROM cadastre.fn_regimes($1)`,
      [subjectKey]
    )

    return res.rows.map((r) => ({
      id: r.id,
      source: r.source,
      kind: r.kind,
      tier: r.tier,
      esdId: r.esd_id,
      nameSl: r.name_sl,
      legalRef: r.legal_ref,
      severity: r.severity,
      asOf: r.as_of,
    }))
  } catch {
    return []
  }
}

export async function GET(req: NextRequest) {
  const clientIp = getTrustedClientIp(req.headers)
  if (isRateLimited(clientIp)) {
    return NextResponse.json(
      { error: "Preveč zahtevkov. Poskusite znova čez nekaj minut." },
      { status: 429 }
    )
  }

  const sp = req.nextUrl.searchParams
  const rawParcel = (sp.get("parcelNumber") ?? "").replaceAll("-", "/").trim()

  const parsed = PrecheckQuerySchema.safeParse({
    koId: sp.get("koId"),
    parcelNumber: rawParcel,
    era: sp.get("era") || undefined,
    finished: sp.get("finished") || undefined,
    inspectionActive: sp.get("inspectionActive") || undefined,
  })

  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Neveljavni parametri poizvedbe (koId, parcelNumber).",
        issues: parsed.error.issues,
      },
      { status: 400 }
    )
  }

  const pool = getGeoPool()
  if (!pool) {
    return NextResponse.json(
      { error: "Prostorska podatkovna baza trenutno ni na voljo." },
      { status: 503 }
    )
  }

  const { koId, parcelNumber, era, finished, inspectionActive } = parsed.data

  try {
    const parcel = await withTimeout(
      queryParcelCore(pool, koId, parcelNumber),
      PRECHECK_TIMEOUT_MS
    )

    if (!parcel) {
      return NextResponse.json(
        { error: "Izbrane parcele ni mogoče najti v katastru nepremičnin." },
        { status: 404 }
      )
    }

    const subjectKey = buildSubjectKey({
      type: "parcel",
      eid: parcel.eid,
    })

    const parcelKoId = Number(parcel.ko_id)
    const [buildings, protectionRegimes] = await withTimeout(
      Promise.all([
        queryBuildingsForParcel(
          pool,
          parcel.eid,
          parcelKoId,
          parcel.parcel_number
        ),
        queryProtectionRegimes(pool, subjectKey),
      ]),
      PRECHECK_TIMEOUT_MS
    )

    const result = buildLegalizationPrecheck({
      koId: Number(parcel.ko_id),
      koName: parcel.ko_name?.trim() || `k.o. ${parcel.ko_id}`,
      parcelNumber: parcel.parcel_number,
      municipality: parcel.municipality?.trim() || null,
      areaOfficialM2:
        parcel.area_official_m2 !== null &&
        Number.isFinite(Number(parcel.area_official_m2))
          ? Number(parcel.area_official_m2)
          : null,
      buildings,
      protectionRegimes,
      answers: {
        era: era ?? "unknown",
        finished:
          finished === "true" ? true : finished === "false" ? false : null,
        inspectionActive:
          inspectionActive === "true"
            ? true
            : inspectionActive === "false"
              ? false
              : null,
      },
      gz1cNoticeSl: GZ1C_LEGISLATIVE_STATUS_NOTICE_SL,
    })

    return NextResponse.json(result, {
      status: 200,
      headers: {
        "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
      },
    })
  } catch (err) {
    console.error("Legalization precheck DB error", {
      message: err instanceof Error ? err.message : String(err),
    })

    return NextResponse.json(
      { error: "Prostorska podatkovna baza trenutno ni odzivna." },
      { status: 503 }
    )
  }
}
