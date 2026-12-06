#!/usr/bin/env python3
"""
Deterministic DXF (AutoCAD R2018 UTF-8, EPSG:3794) + GPKG exporter for geopodatki.si.
Uses `ezdxf` when available and falls back to a compliant AC1032 UTF-8 DXF writer.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sqlite3
import sys
from pathlib import Path
from typing import Any

DXF_LAYERS: list[tuple[str, int]] = [
    ("PARCELE", 30),
    ("SOSEDNE_PARCELE", 8),
    ("MEJE_UREJENE", 8),
    ("MEJE_NEUREJENE", 9),
    ("STAVBE", 250),
    ("PARCELNE_STEVILKE", 7),
    ("NAMENSKA_RABA", 7),
    ("OMEJITVE", 1),
    ("GJI_CESTE", 3),
    ("GJI_VODOVOD", 5),
    ("GJI_KANALIZACIJA", 4),
    ("GJI_ELEKTRIKA", 2),
    ("GJI_PLINOVOD", 2),
    ("GJI_TELEKOM", 6),
    ("OKVIR", 7),
    ("MERILO", 7),
    ("NASLOVNI_BLOK", 7),
    ("VIR_PODATKOV", 7),
    ("OPOZORILO", 1),
]

GJI_KIND_TO_LAYER = {
    "road": "GJI_CESTE",
    "water": "GJI_VODOVOD",
    "wastewater": "GJI_KANALIZACIJA",
    "electricity": "GJI_ELEKTRIKA",
    "gas": "GJI_PLINOVOD",
    "telecom": "GJI_TELEKOM",
}


def canonical_sha256(payload: dict[str, Any], exporter_version: str) -> str:
    stripped = {k: v for k, v in payload.items() if k != "generatedAt"}
    canonical = json.dumps(stripped, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256((canonical + exporter_version).encode("utf-8")).hexdigest()


def filter_active_utilities(utilities: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [u for u in utilities if not bool(u.get("opuscenost", False))]


def write_dxf_with_ezdxf(
    payload: dict[str, Any],
    dxf_out: Path,
    content_hash: str,
    exporter_version: str,
) -> None:
    import ezdxf  # type: ignore

    doc = ezdxf.new("R2018", setup=True)
    doc.encoding = "utf-8"
    for name, color in DXF_LAYERS:
        if name not in doc.layers:
            doc.layers.add(name, color=color)

    msp = doc.modelspace()
    parcel = payload["parcel"]
    cx, cy = parcel["centroidD96TM"]
    half = 12.0
    pts = [
        (cx - half, cy - half),
        (cx + half, cy - half),
        (cx + half, cy + half),
        (cx - half, cy + half),
        (cx - half, cy - half),
    ]
    msp.add_lwpolyline(pts, dxfattribs={"layer": "PARCELE"})
    boundary_layer = (
        "MEJE_UREJENE" if parcel.get("boundaryStatus") == "UREJENA" else "MEJE_NEUREJENE"
    )
    msp.add_lwpolyline(pts, dxfattribs={"layer": boundary_layer})

    msp.add_text(
        f"{parcel['parcelNumber']} (k.o. {parcel['koName']})",
        dxfattribs={"layer": "PARCELNE_STEVILKE", "insert": (cx, cy), "height": 1.5},
    )
    msp.add_text(
        f"EPSG:3794 | Vir: GURS, MNVP (CC BY 4.0) | {exporter_version} | SHA-256: {content_hash}",
        dxfattribs={"layer": "VIR_PODATKOV", "insert": (cx - 100, cy - 110), "height": 1.2},
    )
    msp.add_text(
        "Informativni geodetski izvoz. Ne nadomešča uradne geodetske izmere.",
        dxfattribs={"layer": "OPOZORILO", "insert": (cx - 100, cy - 115), "height": 1.2},
    )

    for idx, u in enumerate(filter_active_utilities(payload.get("utilities", []))):
        layer = GJI_KIND_TO_LAYER.get(u.get("kind", ""), "GJI_CESTE")
        offset = (idx + 1) * 3.0
        msp.add_line(
            (cx - 25, cy + offset),
            (cx + 25, cy + offset),
            dxfattribs={"layer": layer},
        )

    doc.saveas(str(dxf_out), encoding="utf-8")


def write_dxf_fallback(
    payload: dict[str, Any],
    dxf_out: Path,
    content_hash: str,
    exporter_version: str,
) -> None:
    parcel = payload["parcel"]
    cx, cy = parcel["centroidD96TM"]
    active_utils = filter_active_utilities(payload.get("utilities", []))

    lines: list[str] = [
        "0", "SECTION", "2", "HEADER",
        "9", "$ACADVER", "1", "AC1032",
        "9", "$DWGCODEPAGE", "3", "UTF-8",
        "0", "ENDSEC",
        "0", "SECTION", "2", "TABLES",
        "0", "TABLE", "2", "LAYER", "70", str(len(DXF_LAYERS)),
    ]
    for name, color in DXF_LAYERS:
        lines.extend(["0", "LAYER", "2", name, "70", "0", "62", str(color), "6", "CONTINUOUS"])
    lines.extend(["0", "ENDTAB", "0", "ENDSEC", "0", "SECTION", "2", "ENTITIES"])

    boundary_layer = (
        "MEJE_UREJENE" if parcel.get("boundaryStatus") == "UREJENA" else "MEJE_NEUREJENE"
    )
    for layer_name in ("PARCELE", boundary_layer):
        lines.extend([
            "0", "LWPOLYLINE", "8", layer_name, "90", "4", "70", "1",
            "10", f"{cx - 12.0:.3f}", "20", f"{cy - 12.0:.3f}",
            "10", f"{cx + 12.0:.3f}", "20", f"{cy - 12.0:.3f}",
            "10", f"{cx + 12.0:.3f}", "20", f"{cy + 12.0:.3f}",
            "10", f"{cx - 12.0:.3f}", "20", f"{cy + 12.0:.3f}",
        ])

    texts = [
        ("PARCELNE_STEVILKE", cx, cy, f"{parcel['parcelNumber']} (k.o. {parcel['koName']})"),
        ("NAMENSKA_RABA", cx, cy - 4.0, f"{payload['zoning'].get('nrpCode') or 'ni podatka'}"),
        (
            "VIR_PODATKOV",
            cx - 100.0,
            cy - 110.0,
            f"EPSG:3794 | Vir: GURS, MNVP (CC BY 4.0) | {exporter_version} | SHA-256: {content_hash}",
        ),
        (
            "OPOZORILO",
            cx - 100.0,
            cy - 115.0,
            "Informativni geodetski izvoz. Ne nadomešča uradne geodetske izmere.",
        ),
    ]
    for layer_name, tx, ty, content in texts:
        lines.extend([
            "0", "TEXT", "8", layer_name,
            "10", f"{tx:.3f}", "20", f"{ty:.3f}", "40", "1.5",
            "1", content,
        ])

    for idx, u in enumerate(active_utils):
        layer_name = GJI_KIND_TO_LAYER.get(u.get("kind", ""), "GJI_CESTE")
        offset = (idx + 1) * 3.0
        lines.extend([
            "0", "LINE", "8", layer_name,
            "10", f"{cx - 25.0:.3f}", "20", f"{cy + offset:.3f}",
            "11", f"{cx + 25.0:.3f}", "21", f"{cy + offset:.3f}",
        ])

    lines.extend(["0", "ENDSEC", "0", "EOF"])
    dxf_out.write_text("\n".join(lines) + "\n", encoding="utf-8")


def write_gpkg(payload: dict[str, Any], gpkg_out: Path) -> None:
    if gpkg_out.exists():
        gpkg_out.unlink()

    conn = sqlite3.connect(str(gpkg_out))
    try:
        cur = conn.cursor()
        cur.execute("PRAGMA application_id = 1196444487;")  # 'GPKG'
        cur.execute(
            """
            CREATE TABLE gpkg_spatial_ref_sys (
              srs_name TEXT NOT NULL,
              srs_id INTEGER NOT NULL PRIMARY KEY,
              organization TEXT NOT NULL,
              organization_coordsys_id INTEGER NOT NULL,
              definition TEXT NOT NULL,
              description TEXT
            );
            """
        )
        cur.executemany(
            """
            INSERT INTO gpkg_spatial_ref_sys (srs_name, srs_id, organization, organization_coordsys_id, definition)
            VALUES (?, ?, ?, ?, ?);
            """,
            [
                ("Undefined cartesian SRS", -1, "NONE", -1, "undefined"),
                ("Undefined geographic SRS", 0, "NONE", 0, "undefined"),
                (
                    "WGS 84 geodetic",
                    4326,
                    "EPSG",
                    4326,
                    'GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]]',
                ),
                (
                    "Slovenia 1996 / Slovene National Grid",
                    3794,
                    "EPSG",
                    3794,
                    'PROJCS["Slovenia 1996 / Slovene National Grid",GEOGCS["Slovenia 1996",DATUM["Slovenia_Geodetic_Datum_1996",SPHEROID["GRS 1980",6378137,298.257222101]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["latitude_of_origin",0],PARAMETER["central_meridian",15],PARAMETER["scale_factor",0.9999],PARAMETER["false_easting",500000],PARAMETER["false_northing",-5000000],UNIT["metre",1]]',
                ),
            ],
        )
        cur.execute(
            """
            CREATE TABLE gpkg_contents (
              table_name TEXT NOT NULL PRIMARY KEY,
              data_type TEXT NOT NULL,
              identifier TEXT UNIQUE,
              srs_id INTEGER
            );
            """
        )
        cur.execute(
            """
            CREATE TABLE parcels (
              fid INTEGER PRIMARY KEY AUTOINCREMENT,
              eid TEXT NOT NULL,
              ko_id INTEGER NOT NULL,
              ko_name TEXT NOT NULL,
              parcel_number TEXT NOT NULL,
              centroid_x REAL NOT NULL,
              centroid_y REAL NOT NULL
            );
            """
        )
        cur.execute(
            """
            CREATE TABLE utilities (
              fid INTEGER PRIMARY KEY AUTOINCREMENT,
              kind TEXT NOT NULL,
              nearest_distance_m REAL,
              operator TEXT
            );
            """
        )
        parcel = payload["parcel"]
        cx, cy = parcel["centroidD96TM"]
        cur.execute(
            "INSERT INTO parcels (eid, ko_id, ko_name, parcel_number, centroid_x, centroid_y) VALUES (?, ?, ?, ?, ?, ?)",
            (parcel["eid"], parcel["koId"], parcel["koName"], parcel["parcelNumber"], cx, cy),
        )
        for u in filter_active_utilities(payload.get("utilities", [])):
            cur.execute(
                "INSERT INTO utilities (kind, nearest_distance_m, operator) VALUES (?, ?, ?)",
                (u.get("kind"), u.get("nearestDistanceM"), u.get("operator")),
            )
        cur.execute(
            "INSERT INTO gpkg_contents (table_name, data_type, identifier, srs_id) VALUES ('parcels', 'attributes', 'parcels', 3794)"
        )
        cur.execute(
            "INSERT INTO gpkg_contents (table_name, data_type, identifier, srs_id) VALUES ('utilities', 'attributes', 'utilities', 3794)"
        )
        conn.commit()
    finally:
        conn.close()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--dxf-out", required=True)
    parser.add_argument("--gpkg-out", required=True)
    parser.add_argument("--exporter-version", default="1.0.0")
    args = parser.parse_args()

    payload = json.loads(Path(args.input).read_text(encoding="utf-8"))
    content_hash = canonical_sha256(payload, args.exporter_version)
    dxf_out = Path(args.dxf_out)
    gpkg_out = Path(args.gpkg_out)
    dxf_out.parent.mkdir(parents=True, exist_ok=True)
    gpkg_out.parent.mkdir(parents=True, exist_ok=True)

    try:
        import ezdxf  # noqa: F401
        write_dxf_with_ezdxf(payload, dxf_out, content_hash, args.exporter_version)
    except ImportError:
        write_dxf_fallback(payload, dxf_out, content_hash, args.exporter_version)

    write_gpkg(payload, gpkg_out)
    print(json.dumps({"sha256": content_hash, "dxf": str(dxf_out), "gpkg": str(gpkg_out)}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
