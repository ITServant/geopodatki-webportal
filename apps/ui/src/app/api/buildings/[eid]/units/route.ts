import { evaluateProstoriDegradation } from "@itservant/mod-cadastre"
import { NextResponse, type NextRequest } from "next/server"

import { getGeoPool } from "@/lib/geo-db"

export interface BuildingUnitItemDto {
  eid: string
  koId: number
  stavbaId: number
  delStavbeId: number
  idZnak: string | null
  floor: number | null
  floorLabel: string
  partType: string
  areaNetM2: number | null
  areaUsableM2: number | null
  roomsCount: number | null
  rooms: {
    prostorId: string
    roomType: string
    roomLabelSl: string
    areaM2: number | null
    isAncillary: boolean
  }[]
  roomBreakdown: string
  completeness: "complete" | "partial" | "none"
  hasLumpedAncillary: boolean
  uiChipSl: string | null
  canonicalPath: string
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ eid: string }> }
) {
  const { eid } = await context.params
  const cleanEid = decodeURIComponent(eid).trim()
  if (!cleanEid) {
    return NextResponse.json(
      { error: "Manjka identifikator stavbe (eid)." },
      { status: 400 }
    )
  }

  const pool = getGeoPool()
  if (!pool) {
    return NextResponse.json(
      { error: "Geoprostorska baza ni dosegljiva." },
      { status: 503 }
    )
  }

  const koStMatch = /^(\d+)-(\d+)$/.exec(cleanEid)
  const koFilter = koStMatch ? Number(koStMatch[1]) : null
  const stFilter = koStMatch ? Number(koStMatch[2]) : null

  const bRes = await pool.query<{
    stavba_eid: string
    ko_id: number
    building_number: number | null
    year_built: number | null
  }>(
    koFilter && stFilter
      ? `SELECT stavba_eid, ko_id, building_number, year_built
         FROM cadastre.buildings
         WHERE stavba_eid = $1 OR (ko_id = $2 AND building_number = $3)
         LIMIT 1`
      : `SELECT stavba_eid, ko_id, building_number, year_built
         FROM cadastre.buildings
         WHERE stavba_eid = $1
         LIMIT 1`,
    koFilter && stFilter ? [cleanEid, koFilter, stFilter] : [cleanEid]
  )
  const bldg = bRes.rows[0]
  const resolvedStavbaEid = bldg?.stavba_eid ?? cleanEid

  const uRes = await pool.query<{
    eid: string
    ko_id: number
    stavba_id: number
    del_stavbe_id: number
    id_znak: string | null
    part_type: string
    floor: number | null
    floor_label: string | null
    area_net_m2: string | null
    area_usable_m2: string | null
    rooms_count: number | null
    has_elevator: boolean | null
    year_built: number | null
    prostori_completeness: "complete" | "partial" | "none"
    has_lumped_ancillary: boolean
  }>(
    koFilter && stFilter
      ? `SELECT eid, ko_id, stavba_id, del_stavbe_id, id_znak, part_type,
                floor, floor_label, area_net_m2::text, area_usable_m2::text,
                rooms_count, has_elevator, year_built,
                prostori_completeness, has_lumped_ancillary
         FROM cadastre.deli_stavb
         WHERE stavba_eid = $1 OR (ko_id = $2 AND stavba_id = $3)
         ORDER BY floor ASC NULLS LAST, del_stavbe_id ASC`
      : `SELECT eid, ko_id, stavba_id, del_stavbe_id, id_znak, part_type,
                floor, floor_label, area_net_m2::text, area_usable_m2::text,
                rooms_count, has_elevator, year_built,
                prostori_completeness, has_lumped_ancillary
         FROM cadastre.deli_stavb
         WHERE stavba_eid = $1
         ORDER BY floor ASC NULLS LAST, del_stavbe_id ASC`,
    koFilter && stFilter
      ? [resolvedStavbaEid, koFilter, stFilter]
      : [resolvedStavbaEid]
  )

  const unitEids = uRes.rows.map((u) => u.eid)
  const roomsByUnit = new Map<
    string,
    {
      prostorId: string
      roomType: string
      roomLabelSl: string
      areaM2: number | null
      isAncillary: boolean
    }[]
  >()

  if (unitEids.length > 0) {
    const rRes = await pool.query<{
      del_stavbe_eid: string
      prostor_id: string
      room_type: string
      room_label_sl: string
      area_m2: string | null
      is_ancillary: boolean
    }>(
      `SELECT del_stavbe_eid, prostor_id, room_type, room_label_sl, area_m2::text, is_ancillary
       FROM cadastre.prostori
       WHERE del_stavbe_eid = ANY($1::text[])
       ORDER BY is_ancillary ASC, area_m2 DESC NULLS LAST`,
      [unitEids]
    )
    for (const r of rRes.rows) {
      const list = roomsByUnit.get(r.del_stavbe_eid) ?? []
      list.push({
        prostorId: r.prostor_id,
        roomType: r.room_type,
        roomLabelSl: r.room_label_sl,
        areaM2: r.area_m2 ? Number(r.area_m2) : null,
        isAncillary: r.is_ancillary,
      })
      roomsByUnit.set(r.del_stavbe_eid, list)
    }
  }

  const units: BuildingUnitItemDto[] = uRes.rows.map((row) => {
    const rawRooms = roomsByUnit.get(row.eid) ?? []
    const evaluated = evaluateProstoriDegradation({
      eid: row.eid,
      areaUsableM2: row.area_usable_m2 ? Number(row.area_usable_m2) : null,
      areaNetM2: row.area_net_m2 ? Number(row.area_net_m2) : null,
      prostoriCompleteness: row.prostori_completeness,
      hasLumpedAncillary: row.has_lumped_ancillary,
      rooms: rawRooms,
    })

    const roomBreakdown =
      evaluated.rooms.length > 0
        ? evaluated.rooms
            .slice(0, 4)
            .map((rm) =>
              rm.areaM2 !== null
                ? `${rm.roomLabelSl} (${rm.areaM2.toFixed(1).replace(".", ",")} m²)`
                : rm.roomLabelSl
            )
            .join(", ")
        : evaluated.hasLumpedAncillary
          ? "Vključuje pomožne prostore"
          : "Podrobnosti prostorov niso na voljo"

    return {
      eid: row.eid,
      koId: row.ko_id,
      stavbaId: row.stavba_id,
      delStavbeId: row.del_stavbe_id,
      idZnak: row.id_znak,
      floor: row.floor,
      floorLabel:
        row.floor_label ??
        (row.floor !== null
          ? `${String(row.floor)}. nadstropje`
          : "Neznana etaža"),
      partType: row.part_type,
      areaNetM2: evaluated.officialNetAreaM2,
      areaUsableM2: evaluated.officialUsableAreaM2,
      roomsCount: row.rooms_count,
      rooms: evaluated.rooms,
      roomBreakdown,
      completeness: row.prostori_completeness,
      hasLumpedAncillary: row.has_lumped_ancillary,
      uiChipSl: evaluated.uiChipSl,
      canonicalPath: `/stanovanje/${String(row.ko_id)}/${String(row.stavba_id)}/${String(row.del_stavbe_id)}`,
    }
  })

  const floorSet = new Set(units.map((u) => u.floorLabel))
  const hasElevator = uRes.rows.some((u) => u.has_elevator === true)
  const yearBuilt = bldg?.year_built ?? uRes.rows[0]?.year_built ?? null

  return NextResponse.json({
    building: {
      eid: cleanEid,
      koId: bldg?.ko_id ?? units[0]?.koId ?? null,
      stavbaId: bldg?.building_number ?? units[0]?.stavbaId ?? null,
      yearBuilt,
      floors: floorSet.size,
      hasElevator,
      unitsCount: units.length,
    },
    floors: Array.from(floorSet),
    units,
    ambiguityNoteSl:
      "Slovenski Register prostorskih enot (RPE) se zaključi pri hišni številki. Izberite etažo ter primerjajte uporabno površino (m²) in sobnost ali vnesite neposreden ID znak.",
  })
}
