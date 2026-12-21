import {
  buildElaborateV1,
  type ElaborateV1Input,
} from "@itservant/mod-cadastre"
import { renderEmailTemplate } from "@itservant/mod-ops"
import { describe, expect, it } from "vitest"

import {
  assertValidAuthOrigin,
  normalizeAuthEmail,
  resolvePublicAuthOrigin,
  rewriteMagicLinkOrigin,
} from "@/lib/auth-origin"
import { resolveArchetypeLabelOverrideSl } from "@/lib/canonical-subject"

describe("Batch 1 — Critical Unblockers & Logic Fixes (Anže QA #3, #13, #14, #15)", () => {
  describe("#3 Magic Link origin helper & account binding normalization", () => {
    it("never returns 0.0.0.0 in production and derives origin from configured env vars", () => {
      const env = {
        NODE_ENV: "production",
        BETTER_AUTH_URL: "https://geopodatki.si",
      }
      expect(resolvePublicAuthOrigin(undefined, env)).toBe(
        "https://geopodatki.si"
      )
      expect(() =>
        assertValidAuthOrigin("http://0.0.0.0:3000", "production")
      ).toThrow(/0\.0\.0\.0/)
      expect(() =>
        assertValidAuthOrigin("http://localhost:3000", "production")
      ).toThrow(/localhost/)
    })

    it("falls back to x-forwarded-proto + x-forwarded-host when env vars are missing or 0.0.0.0", () => {
      const headers = new Headers({
        "x-forwarded-proto": "https",
        "x-forwarded-host": "geopodatki.si",
        host: "0.0.0.0:3000",
      })
      const env = {
        NODE_ENV: "production",
        BETTER_AUTH_URL: "http://0.0.0.0:3000",
        NEXT_PUBLIC_APP_URL: "http://localhost:3000",
      }
      expect(resolvePublicAuthOrigin(headers, env)).toBe(
        "https://geopodatki.si"
      )
    })

    it("rewrites 0.0.0.0 magic-link URLs to the public origin while preserving path and query", () => {
      const rewritten = rewriteMagicLinkOrigin(
        "http://0.0.0.0:3000/api/auth/magic-link/verify?token=abc123&callbackURL=%2Fsl%2Fracun",
        "https://geopodatki.si"
      )
      expect(rewritten).toBe(
        "https://geopodatki.si/api/auth/magic-link/verify?token=abc123&callbackURL=%2Fsl%2Fracun"
      )
    })

    it("normalizes email casing and whitespace so verification binds to existing user rows", () => {
      expect(normalizeAuthEmail("  Anze.Test@Example.SI ")).toBe(
        "anze.test@example.si"
      )
    })
  })

  describe("#13 dxf_only confirmation email CTA", () => {
    it("does NOT render 'Prenesite poročilo PDF' and renders CAD download CTA for dxf_only", () => {
      const rendered = renderEmailTemplate({
        template: "order_confirmed_b2c",
        orderId: "b46c3465-0000-4000-8000-000000000001",
        amountEurCents: 990,
        parcelLabel: "1739/694-5",
        packageType: "dxf_only",
        dxfUrl: "https://geopodatki.si/sl/analiza/1739/694-5",
        accountUrl: "https://geopodatki.si/racun",
      })
      expect(rendered.html).not.toContain("Prenesite poročilo PDF")
      expect(rendered.text).not.toContain("Prenos poročila PDF")
      expect(rendered.html).toContain("Prenesite CAD datoteke (DXF/GPKG)")
      expect(rendered.text).toContain("Prenos CAD datotek (DXF/GPKG)")
    })

    it("keeps 'Prenesite poročilo PDF' for PDF-inclusive B2C orders", () => {
      const rendered = renderEmailTemplate({
        template: "order_confirmed_b2c",
        orderId: "b46c3465-0000-4000-8000-000000000002",
        amountEurCents: 1490,
        parcelLabel: "1739/694-5",
        packageType: "pdf_report",
        pdfUrl: "https://geopodatki.si/sl/analiza/1739/694-5",
        accountUrl: "https://geopodatki.si/racun",
      })
      expect(rendered.html).toContain("Prenesite poročilo PDF")
    })
  })

  describe("#14 Archetype classifier for single-unit terraced house", () => {
    it("does NOT classify a building with partsCount=1 (deli stavb: 1) as VEČSTANOVANJSKA STAVBA", () => {
      expect(
        resolveArchetypeLabelOverrideSl("HISA", [
          {
            typeLabel: "vmesna vrstna stavba (večstanovanjska)",
            floors: 4,
            partsCount: 1,
          },
        ])
      ).toBeNull()
    })

    it("classifies a multi-unit building (partsCount > 1) with block/floors indicator as VEČSTANOVANJSKA STAVBA", () => {
      expect(
        resolveArchetypeLabelOverrideSl("HISA", [
          {
            typeLabel: "stanovanjski blok",
            floors: 5,
            partsCount: 12,
          },
        ])
      ).toBe("VEČSTANOVANJSKA STAVBA")
    })
  })

  describe("#15 GZ-1 vs GZ-1C Step 1 in recommendedNextSteps", () => {
    const baseInput: Omit<ElaborateV1Input, "buildings" | "parcelNumber"> = {
      snapshotId: "snap-test-batch1",
      eid: "1000000000000001",
      koId: 1739,
      koName: "Ljubljana",
      municipality: "Ljubljana",
      areaOfficialM2: 200,
      areaGeomM2: 200,
      centroidD96TM: [462000, 101000],
      boundaryStatus: "UREJENA",
      geometry: {
        maxInscribedRectWM: null,
        maxInscribedRectHM: null,
        maxInscribedRectAreaM2: null,
        rectFillPct: null,
        elongation: null,
        orientationDeg: null,
        existingFz: null,
        obstojecFzPct: null,
      },
      terrain: {
        elevM: 295,
        slopeDeg: 1,
        aspect: null,
      },
      utilities: [],
      nrpCode: "SS",
      nrpLabel: "Splošne stanovanjske površine",
      eupCode: "EUP-1",
      opnRules: [],
      roadCorridor: null,
      arsoHazards: {
        hazardsCompleteness: "complete",
        seismicAgG: null,
        floodHazard: null,
        landslideRisk: null,
        waterProtectionVvo: null,
        natura2000: false,
      },
      urszrHazards: {
        sevesoZone: null,
        nearestShelterDistanceM: null,
        nearestSirenDistanceM: null,
      },
      evrdHeritage: [],
    }

    it("does NOT emit 146.a čl. GZ-1C survey advice for pre-1968 building qualifying under 150. čl. GZ-1", () => {
      const elaborate = buildElaborateV1({
        ...baseInput,
        parcelNumber: "694/5",
        buildings: [
          {
            stavbaEid: "1553",
            stStavbe: "1553",
            registeredInKn: true,
            yearBuilt: 1961,
            floors: 2,
            partsCount: 1,
            footprintAreaM2: 80,
            cadastreFootprintAreaM2: 80,
          },
        ],
      })

      expect(elaborate.legalizationReadiness.existenceBefore1968).toBe(
        "PASS_LIKELY"
      )
      const step1 = elaborate.legalizationReadiness.recommendedNextSteps[0]
      expect(step1).toBeDefined()
      expect(step1?.legalBasis).toContain("150. čl.")
      expect(step1?.legalBasis).not.toContain("146.a")
      expect(step1?.step).not.toContain("146.a")
    })

    it("keeps GZ-1C 146.a čl. Step 1 for post-1967 buildings not qualifying under 150. čl. GZ-1", () => {
      const elaborate = buildElaborateV1({
        ...baseInput,
        parcelNumber: "694/6",
        buildings: [
          {
            stavbaEid: "1554",
            stStavbe: "1554",
            registeredInKn: true,
            yearBuilt: 1995,
            floors: 2,
            partsCount: 1,
            footprintAreaM2: 80,
            cadastreFootprintAreaM2: 80,
          },
        ],
      })

      expect(elaborate.legalizationReadiness.existenceBefore1968).toBe(
        "FAIL_LIKELY"
      )
      const step1 = elaborate.legalizationReadiness.recommendedNextSteps[0]
      expect(step1?.legalBasis).toBe("GZ-1C, 146.a čl.")
    })
  })
})
