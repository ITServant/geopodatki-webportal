import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"

import {
  buildCanonicalUtilityProfile,
  type ElaborateV1,
  type ParcelReportV1,
} from "@itservant/mod-cadastre"

import type { GeoParcelFound } from "./analiza-export-gate"

function ensureClosedRing(ring: [number, number][]): [number, number][] {
  if (ring.length === 0) return []
  const first = ring[0]!
  const last = ring.at(-1)!
  if (first[0] === last[0] && first[1] === last[1]) {
    return ring
  }

  return [...ring, [first[0], first[1]]]
}

function getParcelRingsD96(summary: GeoParcelFound): [number, number][][] {
  const linked = (summary.linkedParcels ?? [])
    .map((lp) => lp.ringD96)
    .filter((r): r is [number, number][] => Array.isArray(r) && r.length >= 3)

  if (linked.length > 0) return linked
  if (summary.parcelRingD96 && summary.parcelRingD96.length >= 3) {
    return [summary.parcelRingD96]
  }

  // Fallback synthetic box around centroid only when ring geometry is absent
  const half = Math.sqrt(Math.max(summary.areaOfficialM2, 100)) / 2
  const cx = summary.centroidD96X
  const cy = summary.centroidD96Y

  return [
    [
      [cx - half, cy - half],
      [cx + half, cy - half],
      [cx + half, cy + half],
      [cx - half, cy + half],
      [cx - half, cy - half],
    ],
  ]
}

function getBoundsD96(
  rings: [number, number][][],
  cx: number,
  cy: number
): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity

  for (const ring of rings) {
    for (const [x, y] of ring) {
      if (x < minX) minX = x
      if (y < minY) minY = y
      if (x > maxX) maxX = x
      if (y > maxY) maxY = y
    }
  }

  if (!Number.isFinite(minX)) {
    return { minX: cx - 20, minY: cy - 20, maxX: cx + 20, maxY: cy + 20 }
  }

  return { minX, minY, maxX, maxY }
}

function dxfLwPolyline(
  layer: string,
  ring: [number, number][],
  closed = true
): string {
  const pts = closed && ring.length > 1 ? ring : ensureClosedRing(ring)
  const cleanPts =
    pts.length > 1 &&
    pts[0]![0] === pts.at(-1)![0] &&
    pts[0]![1] === pts.at(-1)![1]
      ? pts.slice(0, -1)
      : pts

  const lines: string[] = [
    "0",
    "LWPOLYLINE",
    "8",
    layer,
    "90",
    String(cleanPts.length),
    "70",
    closed ? "1" : "0",
  ]

  for (const [x, y] of cleanPts) {
    lines.push("10", x.toFixed(3), "20", y.toFixed(3))
  }

  return lines.join("\n")
}

export function transliterateDxfAscii(text: string): string {
  const map: Record<string, string> = {
    č: "c",
    Č: "C",
    š: "s",
    Š: "S",
    ž: "z",
    Ž: "Z",
    ć: "c",
    Ć: "C",
    đ: "d",
    Đ: "D",
  }

  return text
    .replaceAll(/[čČšŠžŽćĆđĐ]/g, (ch) => map[ch] ?? ch)
    .normalize("NFD")
    .replaceAll(/[\u{300}-\u{36F}]/gu, "")
    .replaceAll(/[\r\n]+/g, " ")
    .replaceAll(/[^\u{20}-\u{7E}]/gu, " ")
    .trim()
}

function dxfText(
  layer: string,
  x: number,
  y: number,
  height: number,
  text: string
): string {
  return [
    "0",
    "TEXT",
    "8",
    layer,
    "10",
    x.toFixed(3),
    "20",
    y.toFixed(3),
    "40",
    height.toFixed(2),
    "1",
    transliterateDxfAscii(text),
  ].join("\n")
}

const UTILITY_LABEL_SL: Record<string, string> = {
  water: "vodovod",
  wastewater: "kanalizacija",
  electricity: "elektrika",
  road: "cestni priključek",
  telecom: "telekomunikacije",
  district_heating: "daljinsko ogrevanje",
  gas: "plinovod",
  other: "ostala infrastruktura",
}

export function buildAnalizaDxf(
  summary: GeoParcelFound,
  elaborate: ElaborateV1,
  bufferM = 100,
  zkgjiFeatures?: { kind: string; coordsD96: [number, number][][] }[]
): string {
  const parcelRings = getParcelRingsD96(summary)
  const buildingRings = (summary.buildingRingsD96 ?? []).filter(
    (r) => r.length >= 3
  )
  const allRings = [...parcelRings, ...buildingRings]
  const bounds = getBoundsD96(
    allRings,
    summary.centroidD96X,
    summary.centroidD96Y
  )

  const frameRing: [number, number][] = [
    [bounds.minX - bufferM, bounds.minY - bufferM],
    [bounds.maxX + bufferM, bounds.minY - bufferM],
    [bounds.maxX + bufferM, bounds.maxY + bufferM],
    [bounds.minX - bufferM, bounds.maxY + bufferM],
  ]

  const entities: string[] = []

  // Parcel polygons on PARCELE
  for (const ring of parcelRings) {
    entities.push(dxfLwPolyline("PARCELE", ring, true))
  }

  // Building polygons on STAVBE
  for (const bRing of buildingRings) {
    entities.push(dxfLwPolyline("STAVBE", bRing, true))
  }

  // Inscribed rectangle on OKVIR
  if (
    summary.inscribedRect?.polygonD96 &&
    summary.inscribedRect.polygonD96.length >= 3
  ) {
    entities.push(
      dxfLwPolyline("OKVIR", summary.inscribedRect.polygonD96, true)
    )
  }

  // Context buffer frame on OKVIR
  entities.push(dxfLwPolyline("OKVIR", frameRing, true))

  // Utility vector lines on GJI (when real ZKGJI vector features are available)
  for (const feat of zkgjiFeatures ?? []) {
    for (const line of feat.coordsD96) {
      if (line.length >= 2) {
        entities.push(dxfLwPolyline("GJI", line, false))
      }
    }
  }

  // Utility annotations on GJI (include all 7 GJI kinds, in Slovenian)
  const gjiOrder = [
    "water",
    "electricity",
    "wastewater",
    "road",
    "telecom",
    "district_heating",
    "gas",
  ]
  const sortedUtilities = [...elaborate.utilities].sort((a, b) => {
    const ia = gjiOrder.indexOf(a.kind)
    const ib = gjiOrder.indexOf(b.kind)

    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
  })
  const hasDistrictHeating = sortedUtilities.some(
    (u) => u.kind === "district_heating"
  )
  const gjiSummaryList = hasDistrictHeating
    ? sortedUtilities
    : [
        ...sortedUtilities,
        {
          kind: "district_heating" as const,
          nearestDistanceM: null,
          operator: null,
        },
      ]
  let utilOffsetY = bounds.maxY + 8
  for (const u of gjiSummaryList.slice(0, 7)) {
    const dist =
      u.nearestDistanceM !== null
        ? `${u.nearestDistanceM.toFixed(1)} m`
        : "ni podatka"
    const label = UTILITY_LABEL_SL[u.kind] ?? u.kind
    entities.push(
      dxfText(
        "GJI",
        bounds.minX,
        utilOffsetY,
        1.4,
        `GJI ${label}: ${dist}${u.operator ? ` (${u.operator})` : ""}`
      )
    )
    utilOffsetY += 2.2
  }

  // Title block on NASLOVNI_BLOK
  const linkedParcelList = (summary.linkedParcels ?? []).filter(
    (lp) =>
      typeof lp.parcelNumber === "string" && lp.parcelNumber.trim().length > 0
  )
  const allParcelNumbers = Array.from(
    new Set([
      elaborate.parcel.parcelNumber,
      ...linkedParcelList.map((lp) => lp.parcelNumber.trim()),
    ])
  )
  const isMergedParcelSet = allParcelNumbers.length > 1
  const combinedAreaM2 = isMergedParcelSet
    ? Math.max(
        elaborate.parcel.areaOfficialM2,
        linkedParcelList.reduce(
          (sum, lp) =>
            sum +
            (typeof lp.areaOfficialM2 === "number" &&
            Number.isFinite(lp.areaOfficialM2)
              ? lp.areaOfficialM2
              : 0),
          0
        )
      )
    : elaborate.parcel.areaOfficialM2
  const parcelLabelDxf = isMergedParcelSet
    ? `Parcele ${allParcelNumbers.join(", ")}`
    : `Parcela ${elaborate.parcel.parcelNumber}`
  const areaFooterText = `${isMergedParcelSet ? "Skupna povrsina" : "Povrsina"}: ${String(Math.round(combinedAreaM2))} m2 | Obcina: ${elaborate.parcel.municipality} | Pas: ${String(bufferM)} m`
  entities.push(
    dxfText(
      "NASLOVNI_BLOK",
      bounds.minX,
      bounds.minY - 8,
      2.2,
      `geopodatki.si | EPSG:3794 | k.o. ${elaborate.parcel.koName} (${String(elaborate.parcel.koId)}) | ${parcelLabelDxf}`
    ),
    dxfText("NASLOVNI_BLOK", bounds.minX, bounds.minY - 12, 1.6, areaFooterText)
  )

  const header = [
    "0",
    "SECTION",
    "2",
    "HEADER",
    "9",
    "$ACADVER",
    "1",
    "AC1015",
    "9",
    "$DWGCODEPAGE",
    "3",
    "ANSI_1252",
    "9",
    "$INSUNITS",
    "70",
    "6",
    "9",
    "$EXTMIN",
    "10",
    (bounds.minX - bufferM).toFixed(3),
    "20",
    (bounds.minY - bufferM).toFixed(3),
    "9",
    "$EXTMAX",
    "10",
    (bounds.maxX + bufferM).toFixed(3),
    "20",
    (bounds.maxY + bufferM).toFixed(3),
    "0",
    "ENDSEC",
  ].join("\n")

  const layerDefs: [string, number][] = [
    ["PARCELE", 3],
    ["STAVBE", 1],
    ["GJI", 5],
    ["OKVIR", 8],
    ["NASLOVNI_BLOK", 7],
  ]

  const tables = [
    "0",
    "SECTION",
    "2",
    "TABLES",
    "0",
    "TABLE",
    "2",
    "LAYER",
    "70",
    String(layerDefs.length),
    ...layerDefs.flatMap(([name, color]) => [
      "0",
      "LAYER",
      "2",
      name,
      "70",
      "0",
      "62",
      String(color),
      "6",
      "CONTINUOUS",
    ]),
    "0",
    "ENDTAB",
    "0",
    "ENDSEC",
  ].join("\n")

  return [
    header,
    tables,
    "0",
    "SECTION",
    "2",
    "ENTITIES",
    ...entities,
    "0",
    "ENDSEC",
    "0",
    "EOF",
    "",
  ].join("\n")
}

function encodeGpkgPolygonBlob(ring: [number, number][], srsId = 3794): Buffer {
  const closed = ensureClosedRing(ring)
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const [x, y] of closed) {
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (x > maxX) maxX = x
    if (y > maxY) maxY = y
  }

  // GeoPackage Binary Header: 8 bytes base + 32 bytes envelope (4 * float64) = 40 bytes
  // Flags: 0x03 = little-endian + envelope type 1 (minX, maxX, minY, maxY)
  const headerSize = 40
  // WKB Polygon: 1 (byteOrder) + 4 (wkbType=3) + 4 (numRings=1) + 4 (numPoints) + 16*N
  const wkbSize = 13 + closed.length * 16
  const buf = Buffer.alloc(headerSize + wkbSize)

  buf.write("GP", 0, 2, "ascii")
  buf.writeUInt8(0, 2) // version 0
  buf.writeUInt8(0x03, 3) // little endian + 2D envelope
  buf.writeInt32LE(srsId, 4)
  buf.writeDoubleLE(minX, 8)
  buf.writeDoubleLE(maxX, 16)
  buf.writeDoubleLE(minY, 24)
  buf.writeDoubleLE(maxY, 32)

  let offset = headerSize
  buf.writeUInt8(1, offset) // WKB little endian
  offset += 1
  buf.writeUInt32LE(3, offset) // wkbPolygon
  offset += 4
  buf.writeUInt32LE(1, offset) // 1 outer ring
  offset += 4
  buf.writeUInt32LE(closed.length, offset)
  offset += 4

  for (const [x, y] of closed) {
    buf.writeDoubleLE(x, offset)
    buf.writeDoubleLE(y, offset + 8)
    offset += 16
  }

  return buf
}

export interface Zces2GpkgCorridor {
  corridor_id: string
  road_category: string
  road_code?: string | null
  road_name?: string | null
  operator: string
  corridor_width_m: number
  overlaps_parcel: boolean
  distance_m: number
}

export async function buildAnalizaGpkg(
  summary: GeoParcelFound,
  elaborate: ElaborateV1,
  parcelReport?: ParcelReportV1 | null,
  zces2Corridors?: readonly Zces2GpkgCorridor[] | null
): Promise<Buffer> {
  const tmpFile = path.join(
    os.tmpdir(),
    `geopodatki-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.gpkg`
  )

  try {
    const db = new DatabaseSync(tmpFile)
    try {
      db.exec(`
        PRAGMA application_id = 1196444487;
        PRAGMA user_version = 10300;
        PRAGMA journal_mode = DELETE;

        CREATE TABLE gpkg_spatial_ref_sys (
          srs_name TEXT NOT NULL,
          srs_id INTEGER NOT NULL PRIMARY KEY,
          organization TEXT NOT NULL,
          organization_coordsys_id INTEGER NOT NULL,
          definition TEXT NOT NULL,
          description TEXT
        );

        INSERT INTO gpkg_spatial_ref_sys VALUES (
          'Slovenia 1996 / Slovene National Grid',
          3794,
          'EPSG',
          3794,
          'PROJCS["Slovenia 1996 / Slovene National Grid",GEOGCS["Slovenia 1996",DATUM["Slovenia_Geodetic_Datum_1996",SPHEROID["GRS 1980",6378137,298.257222101]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["latitude_of_origin",0],PARAMETER["central_meridian",15],PARAMETER["scale_factor",0.9999],PARAMETER["false_easting",500000],PARAMETER["false_northing",-5000000],UNIT["metre",1]]',
          'EPSG:3794 D96/TM'
        );

        CREATE TABLE gpkg_contents (
          table_name TEXT NOT NULL PRIMARY KEY,
          data_type TEXT NOT NULL,
          identifier TEXT UNIQUE,
          description TEXT DEFAULT '',
          last_change DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          min_x DOUBLE,
          min_y DOUBLE,
          max_x DOUBLE,
          max_y DOUBLE,
          srs_id INTEGER,
          CONSTRAINT fk_gc_r_srs_id FOREIGN KEY (srs_id) REFERENCES gpkg_spatial_ref_sys(srs_id)
        );

        CREATE TABLE gpkg_geometry_columns (
          table_name TEXT NOT NULL,
          column_name TEXT NOT NULL,
          geometry_type_name TEXT NOT NULL,
          srs_id INTEGER NOT NULL,
          z TINYINT NOT NULL,
          m TINYINT NOT NULL,
          CONSTRAINT pk_geom_cols PRIMARY KEY (table_name, column_name),
          CONSTRAINT fk_gc_tn FOREIGN KEY (table_name) REFERENCES gpkg_contents(table_name),
          CONSTRAINT fk_gc_srs FOREIGN KEY (srs_id) REFERENCES gpkg_spatial_ref_sys(srs_id)
        );

        CREATE TABLE parcels (
          fid INTEGER PRIMARY KEY AUTOINCREMENT,
          geom BLOB,
          ko_id INTEGER NOT NULL,
          ko_name TEXT NOT NULL,
          parcel_number TEXT NOT NULL,
          municipality TEXT NOT NULL,
          area_official_m2 REAL NOT NULL,
          boundary_status TEXT,
          nrp_code TEXT
        );

        CREATE TABLE buildings (
          fid INTEGER PRIMARY KEY AUTOINCREMENT,
          geom BLOB,
          stavba_eid TEXT NOT NULL,
          st_stavbe TEXT,
          year_built INTEGER,
          parts_count INTEGER NOT NULL,
          registration_status TEXT NOT NULL,
          footprint_area_m2 REAL
        );

        CREATE TABLE utilities (
          fid INTEGER PRIMARY KEY AUTOINCREMENT,
          kind TEXT NOT NULL,
          nearest_distance_m REAL,
          shared_boundary_m REAL NOT NULL,
          intersects INTEGER NOT NULL DEFAULT 0,
          is_underground INTEGER NOT NULL,
          operator TEXT
        );

        CREATE TABLE zces2_corridors (
          fid INTEGER PRIMARY KEY AUTOINCREMENT,
          geom BLOB,
          corridor_id TEXT NOT NULL,
          road_category TEXT NOT NULL,
          road_code TEXT,
          road_name TEXT,
          operator TEXT NOT NULL,
          corridor_width_m INTEGER NOT NULL,
          overlaps_parcel INTEGER NOT NULL,
          distance_m REAL NOT NULL
        );
      `)

      const parcelRings = getParcelRingsD96(summary)
      const buildingRings = (summary.buildingRingsD96 ?? []).filter(
        (r) => r.length >= 3
      )
      const bounds = getBoundsD96(
        [...parcelRings, ...buildingRings],
        summary.centroidD96X,
        summary.centroidD96Y
      )

      const insertParcel = db.prepare(
        `INSERT INTO parcels (geom, ko_id, ko_name, parcel_number, municipality, area_official_m2, boundary_status, nrp_code)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )

      const linked = summary.linkedParcels ?? []
      if (linked.length > 0) {
        for (const [i, element] of linked.entries()) {
          const lp = element!
          const ring =
            lp.ringD96 && lp.ringD96.length >= 3
              ? lp.ringD96
              : (parcelRings[i] ?? parcelRings[0]!)
          insertParcel.run(
            encodeGpkgPolygonBlob(ring, 3794),
            elaborate.parcel.koId,
            elaborate.parcel.koName,
            lp.parcelNumber,
            elaborate.parcel.municipality,
            lp.areaOfficialM2,
            lp.boundaryStatus ?? elaborate.parcel.boundaryStatus ?? "UNKNOWN",
            elaborate.zoning.nrpCode ?? null
          )
        }
      } else {
        insertParcel.run(
          encodeGpkgPolygonBlob(parcelRings[0]!, 3794),
          elaborate.parcel.koId,
          elaborate.parcel.koName,
          elaborate.parcel.parcelNumber,
          elaborate.parcel.municipality,
          elaborate.parcel.areaOfficialM2,
          elaborate.parcel.boundaryStatus ?? "UNKNOWN",
          elaborate.zoning.nrpCode ?? null
        )
      }

      const insertBuilding = db.prepare(
        `INSERT INTO buildings (geom, stavba_eid, st_stavbe, year_built, parts_count, registration_status, footprint_area_m2)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      for (let i = 0; i < elaborate.buildings.length; i += 1) {
        const b = elaborate.buildings[i]!
        const ring = buildingRings[i]
        insertBuilding.run(
          ring ? encodeGpkgPolygonBlob(ring, 3794) : null,
          b.stavbaEid,
          b.stStavbe ?? null,
          b.yearBuilt ?? null,
          b.partsCount,
          b.registrationStatus,
          b.footprintAreaM2 ?? null
        )
      }

      const baseUtilities =
        parcelReport?.utilityDistances ??
        buildCanonicalUtilityProfile(
          elaborate.utilities.map((u) => ({
            parcelEid: elaborate.parcel.eid,
            kind: u.kind === "district_heating" ? "gas" : u.kind,
            nearestDistanceM: u.nearestDistanceM,
            isUnderground: u.isUnderground,
            operator: u.operator,
            opuscenost: false,
          }))
        )
      // Preserve district_heating rows so GPKG utilities layer matches Map / PDF / /analiza 1:1
      const districtHeatingRows = elaborate.utilities
        .filter((u) => u.kind === "district_heating")
        .map((u) => ({
          kind: "district_heating" as const,
          nearestDistanceM: u.nearestDistanceM,
          sharedBoundaryM: u.nearestDistanceM === 0 ? 1 : 0,
          intersects: u.nearestDistanceM === 0,
          isUnderground: true as boolean | null,
          operator: u.operator ?? "GURS ZKGJI",
        }))
      const utilitiesToExport =
        districtHeatingRows.length > 0 &&
        baseUtilities.every((u) => (u.kind as string) !== "district_heating")
          ? [...baseUtilities, ...districtHeatingRows]
          : baseUtilities

      const insertUtil = db.prepare(
        `INSERT INTO utilities (kind, nearest_distance_m, shared_boundary_m, intersects, is_underground, operator) VALUES (?, ?, ?, ?, ?, ?)`
      )
      for (const u of utilitiesToExport) {
        const nearestDist =
          typeof u.nearestDistanceM === "number" &&
          Number.isFinite(u.nearestDistanceM)
            ? u.nearestDistanceM
            : u.intersects
              ? 0
              : null
        const sharedBoundary =
          typeof u.sharedBoundaryM === "number" &&
          Number.isFinite(u.sharedBoundaryM)
            ? u.sharedBoundaryM
            : nearestDist === 0
              ? 1
              : 0
        const isUndergroundInt =
          u.isUnderground === true
            ? 1
            : u.isUnderground === false || u.kind === "road"
              ? 0
              : 1
        insertUtil.run(
          u.kind,
          nearestDist,
          sharedBoundary,
          u.intersects || nearestDist === 0 ? 1 : 0,
          isUndergroundInt,
          u.operator ?? "GURS ZKGJI"
        )
      }

      const insertZces2 = db.prepare(
        `INSERT INTO zces2_corridors (geom, corridor_id, road_category, road_code, road_name, operator, corridor_width_m, overlaps_parcel, distance_m)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      for (const z of zces2Corridors ?? []) {
        insertZces2.run(
          null,
          z.corridor_id,
          z.road_category,
          z.road_code ?? null,
          z.road_name ?? null,
          z.operator,
          z.corridor_width_m,
          z.overlaps_parcel ? 1 : 0,
          Number.isFinite(z.distance_m) ? z.distance_m : 0
        )
      }

      const insertContents = db.prepare(
        `INSERT INTO gpkg_contents (table_name, data_type, identifier, description, min_x, min_y, max_x, max_y, srs_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      insertContents.run(
        "parcels",
        "features",
        "Parcele (EPSG:3794)",
        "Katastrske parcele geopodatki.si",
        bounds.minX,
        bounds.minY,
        bounds.maxX,
        bounds.maxY,
        3794
      )
      insertContents.run(
        "buildings",
        "features",
        "Stavbe (EPSG:3794)",
        "Kataster stavb geopodatki.si",
        bounds.minX,
        bounds.minY,
        bounds.maxX,
        bounds.maxY,
        3794
      )
      insertContents.run(
        "utilities",
        "attributes",
        "ZKGJI vodi (EPSG:3794)",
        "Bližina komunalnih vodov",
        bounds.minX,
        bounds.minY,
        bounds.maxX,
        bounds.maxY,
        3794
      )
      insertContents.run(
        "zces2_corridors",
        "features",
        "ZCes-2 varovalni pasovi cest (EPSG:3794)",
        "Varovalni pasovi državnih cest DRSI / DARS po ZCes-2",
        bounds.minX,
        bounds.minY,
        bounds.maxX,
        bounds.maxY,
        3794
      )

      const insertGeomCol = db.prepare(
        `INSERT INTO gpkg_geometry_columns (table_name, column_name, geometry_type_name, srs_id, z, m)
         VALUES (?, ?, ?, ?, 0, 0)`
      )
      insertGeomCol.run("parcels", "geom", "POLYGON", 3794)
      insertGeomCol.run("buildings", "geom", "POLYGON", 3794)
      insertGeomCol.run("zces2_corridors", "geom", "POLYGON", 3794)
    } finally {
      db.close()
    }

    return await fs.readFile(tmpFile)
  } finally {
    try {
      await fs.unlink(tmpFile)
    } catch {
      // Ignore missing temp file
    }
  }
}
