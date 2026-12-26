import fs from "node:fs"
import path from "node:path"

import { describe, expect, it } from "vitest"

import {
  ETN_INSUFFICIENT_DATA_LABEL,
  ETN_MIN_NATIONAL_ROWS,
  buildMunicipalityFaqItems,
  formatEtnDisplay,
} from "@/lib/obcine-stats"

const UI_ROOT = path.resolve(import.meta.dirname, "..", "..", "..")
const REPO_ROOT = path.resolve(UI_ROOT, "..", "..")

describe("Sprint I10 — formatEtnDisplay 4-state seed-safe guard", () => {
  it("state 1: returns transient refresh copy when dbAvailable is false", () => {
    const res = formatEtnDisplay({
      dbAvailable: false,
      etnMedianEurM2: 3820,
      etnSampleCount: 10,
      etnNationalPricedCount: 1000,
    })
    expect(res.primary).toBe("Tržna evidenca (GURS ETN)")
    expect(res.detail).toContain("osvežujejo")
    expect(res.primary).not.toContain("3.820")
  })

  it("state 2 (low sample / seed guard): suppresses median and shows plain low-sample guidance", () => {
    expect(ETN_MIN_NATIONAL_ROWS).toBe(500)

    const seedRes = formatEtnDisplay({
      dbAvailable: true,
      etnMedianEurM2: 3820,
      etnSampleCount: 10,
      etnNationalPricedCount: 10,
    })
    expect(seedRes.primary).toBe(ETN_INSUFFICIENT_DATA_LABEL)
    expect(seedRes.primary).not.toContain("3.820 €/m²")
    expect(seedRes.detail).not.toContain("n = 0 transakcij")
    expect(seedRes.detail).not.toContain("v pripravi")

    const zeroSliceRes = formatEtnDisplay({
      dbAvailable: true,
      etnMedianEurM2: null,
      etnSampleCount: 0,
      etnNationalPricedCount: 1200,
    })
    expect(zeroSliceRes.primary).toBe(ETN_INSUFFICIENT_DATA_LABEL)
    expect(zeroSliceRes.detail).not.toContain("n = 0 transakcij")
    expect(zeroSliceRes.detail).not.toContain("v pripravi")

    const faq = buildMunicipalityFaqItems(
      {
        obcinaName: "Ljubljana",
        isMestna: true,
        hasDecree: true,
        uradniListRef: "Uradni list RS, št. 75/23",
        responseDays: 30,
      },
      {
        dbAvailable: true,
        etnMedianEurM2: 3820,
        etnSampleCount: 10,
        etnNationalPricedCount: 10,
      }
    )
    expect(faq[1]?.answer).toContain(ETN_INSUFFICIENT_DATA_LABEL)
    expect(faq[1]?.answer).not.toContain("3.820 €/m²")
  })

  it("state 3: suppresses median when national >= 500 and local 0 < n < 5", () => {
    const res = formatEtnDisplay({
      dbAvailable: true,
      etnMedianEurM2: 2900,
      etnSampleCount: 4,
      etnNationalPricedCount: 500,
    })
    expect(res.primary).toBe(ETN_INSUFFICIENT_DATA_LABEL)
    expect(res.detail).toContain("vsaj 5 primerljivih tržnih poslov")
  })

  it("state 4 (unlock): renders formatted median with verified period once national >= 500 and local n >= 5", () => {
    const res = formatEtnDisplay({
      dbAvailable: true,
      etnMedianEurM2: 3820,
      etnSampleCount: 10,
      etnNationalPricedCount: 500,
      etnDatasetAsOf: "2026-12-20",
      etnWindowStart: "2023-02-26",
      etnWindowEnd: "2025-02-26",
    })
    expect(res.primary).toBe("3.820 €/m²")
    expect(res.detail).toBe(
      "n = 10 primerljivih poslov (zadnjih 24 mesecev preverjenih poslov: feb. 2023–feb. 2025 · GURS ETN)"
    )
  })
})

describe("Sprint I10 — /obcine/[slug] ISR poisoning guard & Control Plane PATCH contract", () => {
  it("returns [] from generateStaticParams, sets dynamicParams = true, and opts out of caching on !stats.dbAvailable", () => {
    const pageSrc = fs.readFileSync(
      path.join(UI_ROOT, "src/app/[locale]/(marcom)/obcine/[slug]/page.tsx"),
      "utf8"
    )
    expect(pageSrc).toContain("export const dynamicParams = true")
    expect(pageSrc).toMatch(
      /export function generateStaticParams\(\)\s*\{\s*return \[\]\s*\}/
    )
    expect(pageSrc).toContain("if (!stats.dbAvailable)")
    expect(pageSrc).toContain("noStore()")
  })

  it("enforces official uradni_list_ref for verified decrees in Control Plane PATCH /api/ops/codelists", () => {
    const routeSrc = fs.readFileSync(
      path.join(
        REPO_ROOT,
        "apps/control-plane/src/app/api/ops/codelists/route.ts"
      ),
      "utf8"
    )
    const schemaSrc = fs.readFileSync(
      path.join(REPO_ROOT, "apps/control-plane/src/lib/codelists-schema.ts"),
      "utf8"
    )
    expect(routeSrc).toContain("verifySameOrigin(req)")
    expect(routeSrc).toContain("authorizeControlPlaneOperator(req.headers)")
    expect(routeSrc).toContain("MunicipalityPreemptionPatchSchema")
    expect(routeSrc).toContain("UPDATE cadastre.municipality_preemption")
    expect(schemaSrc).toContain('val.reviewed_by.startsWith("verified_")')
    expect(schemaSrc).toContain("uradni_list_ref")
  })
})
