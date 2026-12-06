import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import {
  buildElaborateV1,
  computeArtifactSha256,
  PartialHazardAdapter,
  FeatureFlaggedUrszrAdapter,
} from "../index.js"

describe("DXF EPSG:3794 + GPKG exporter & content hashing", () => {
  it("computes deterministic SHA-256 content-addressed hashes", () => {
    const base = buildElaborateV1({
      generatedAt: "2026-12-06T12:00:00.000Z",
      snapshotId: "snap-1",
      eid: "1001",
      koId: 1736,
      koName: "Vič",
      parcelNumber: "412/3",
      municipality: "Ljubljana",
      areaOfficialM2: 648,
      areaGeomM2: 648,
      centroidD96TM: [459_812.4, 100_342.8],
      boundaryStatus: "UREJENA",
      geometry: {
        maxInscribedRectWM: 18,
        maxInscribedRectHM: 14,
        maxInscribedRectAreaM2: 252,
        rectFillPct: 38.9,
        elongation: 1.28,
        orientationDeg: 10,
        existingFz: 0.24,
        obstojecFzPct: 24,
      },
      terrain: { elevM: 298, slopeDeg: 1.2, aspect: "J" },
      utilities: [],
      nrpCode: "SSse",
      nrpLabel: "Stanovanjske površine",
      eupCode: "VI-10",
      opnRules: [],
      buildings: [],
      arsoHazards: {
        hazardsCompleteness: "partial",
        seismicAgG: null,
        floodHazard: null,
        landslideRisk: null,
        waterProtectionVvo: null,
        natura2000: false,
      },
      urszrHazards: {
        nearestShelterDistanceM: null,
        nearestSirenDistanceM: null,
        sevesoZone: null,
      },
      evrdHeritage: [],
      roadCorridor: null,
    })

    const h1 = computeArtifactSha256(base, "1.0.0")
    const h2 = computeArtifactSha256(base, "1.0.0")
    const h3 = computeArtifactSha256(base, "1.0.1")

    expect(h1).toHaveLength(64)
    expect(h1).toBe(h2)
    expect(h1).not.toBe(h3)
  })

  it("exports UTF-8 R2018 DXF (EPSG:3794) + GPKG with Slovenian diacritics and excludes opuscenost=true", async () => {
    const arso = new PartialHazardAdapter()
    const urszr = new FeatureFlaggedUrszrAdapter({ enabled: false })
    const elaborate = buildElaborateV1({
      generatedAt: "2026-12-06T12:00:00.000Z",
      snapshotId: "snap-1",
      eid: "1001",
      koId: 1736,
      koName: "Vič-Črnuče Ž",
      parcelNumber: "412/3",
      municipality: "Ljubljana",
      areaOfficialM2: 648,
      areaGeomM2: 648,
      centroidD96TM: [459_812.4, 100_342.8],
      boundaryStatus: "UREJENA",
      geometry: {
        maxInscribedRectWM: 18,
        maxInscribedRectHM: 14,
        maxInscribedRectAreaM2: 252,
        rectFillPct: 38.9,
        elongation: 1.28,
        orientationDeg: 10,
        existingFz: 0.24,
        obstojecFzPct: 24,
      },
      terrain: { elevM: 298, slopeDeg: 1.2, aspect: "J" },
      utilities: [
        {
          parcelEid: "1001",
          kind: "water",
          nearestDistanceM: 4,
          isUnderground: true,
          operator: "VO-KA",
          opuscenost: false,
        },
        {
          parcelEid: "1001",
          kind: "gas",
          nearestDistanceM: 8,
          isUnderground: true,
          operator: "OPUSCEN_PLIN",
          opuscenost: true,
        },
      ],
      nrpCode: "SSse",
      nrpLabel: "Stanovanjske površine",
      eupCode: "VI-10",
      opnRules: [],
      buildings: [],
      arsoHazards: await arso.lookupByParcel("1001"),
      urszrHazards: await urszr.lookupByParcel("1001"),
      evrdHeritage: [],
      roadCorridor: null,
    })

    const tmp = mkdtempSync(path.join(tmpdir(), "gp-dxf-"))
    try {
      const inputJson = path.join(tmp, "elaborate.json")
      const dxfOut = path.join(tmp, "skica.dxf")
      const gpkgOut = path.join(tmp, "skica.gpkg")
      writeFileSync(inputJson, JSON.stringify(elaborate), "utf8")

      const scriptPath = fileURLToPath(
        new URL("../../../../apps/worker/python/export_dxf.py", import.meta.url)
      )
      execFileSync(
        process.env.PYTHON_BIN ?? "/usr/bin/python3",
        [
          scriptPath,
          "--input",
          inputJson,
          "--dxf-out",
          dxfOut,
          "--gpkg-out",
          gpkgOut,
          "--exporter-version",
          "1.0.0",
        ],
        { encoding: "utf8" }
      )

      const dxfContent = readFileSync(dxfOut, "utf8")
      expect(dxfContent).toContain("AC1032")
      expect(dxfContent).toContain("PARCELE")
      expect(dxfContent).toContain("MEJE_UREJENE")
      expect(dxfContent).toContain("VIR_PODATKOV")
      expect(dxfContent).toContain("CC BY 4.0")
      expect(dxfContent).toContain("Vič-Črnuče Ž")
      expect(dxfContent).toContain("459812.400")
      const entitiesIdx = dxfContent.indexOf("ENTITIES")
      const entitiesSection =
        entitiesIdx === -1 ? "" : dxfContent.slice(entitiesIdx)
      expect(dxfContent).not.toContain("OPUSCEN_PLIN")
      expect(entitiesSection).not.toContain("GJI_KANALIZACIJA")

      const gpkgHeader = readFileSync(gpkgOut).subarray(0, 15).toString("utf8")
      expect(gpkgHeader).toBe("SQLite format 3")
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })
})
