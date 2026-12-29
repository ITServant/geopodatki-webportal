import fs from "node:fs"
import path from "node:path"

import { ENTITLEMENT_MATRIX } from "@itservant/mod-ops"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  BUSINESS_MATRIX_COLUMNS,
  BUSINESS_MATRIX_SECTIONS,
  CONSUMER_MATRIX_COLUMNS,
  CONSUMER_MATRIX_SECTIONS,
} from "@/components/cenik/CenikComparisonMatrix"
import { trackUmamiEvent } from "@/lib/analytics"

describe("STAR-116: trackUmamiEvent & /cenik comparison matrix", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("trackUmamiEvent no-ops when window.umami is missing or throws", () => {
    vi.stubGlobal("window", {})
    vi.stubGlobal("navigator", {})
    expect(() => trackUmamiEvent("parcel_search")).not.toThrow()

    const throwingTrack = vi.fn(() => {
      throw new Error("blocked")
    })
    vi.stubGlobal("window", { umami: { track: throwingTrack } })
    expect(() =>
      trackUmamiEvent("checkout_start", { sku: "pdf_report" })
    ).not.toThrow()
    expect(throwingTrack).toHaveBeenCalledTimes(1)
  })

  it("trackUmamiEvent forwards events when allowed and respects DNT/GPC", () => {
    const track = vi.fn()
    vi.stubGlobal("window", { umami: { track } })
    vi.stubGlobal("navigator", {})
    trackUmamiEvent("custom_offer_submit", { segment: "public" })
    expect(track).toHaveBeenCalledWith("custom_offer_submit", {
      segment: "public",
    })

    track.mockClear()
    vi.stubGlobal("window", { umami: { track }, doNotTrack: "1" })
    trackUmamiEvent("analiza_view")
    expect(track).not.toHaveBeenCalled()

    vi.stubGlobal("window", { umami: { track } })
    vi.stubGlobal("navigator", { globalPrivacyControl: true })
    trackUmamiEvent("sample_pdf_click")
    expect(track).not.toHaveBeenCalled()
  })

  it("has 5 consumer columns, 4 business columns, and 5 aligned sections", () => {
    expect(CONSUMER_MATRIX_COLUMNS).toHaveLength(5)
    expect(BUSINESS_MATRIX_COLUMNS).toHaveLength(4)
    expect(CONSUMER_MATRIX_SECTIONS.map((s) => s.title)).toEqual([
      "Kataster in vrednotenje",
      "Tveganja in varstveni režimi",
      "Prostorski akti",
      "Trg in donosnost",
      "Izvozi, CAD/GIS in podpora",
    ])
    expect(BUSINESS_MATRIX_SECTIONS.map((s) => s.title)).toEqual(
      CONSUMER_MATRIX_SECTIONS.map((s) => s.title)
    )

    for (const section of CONSUMER_MATRIX_SECTIONS) {
      for (const row of section.rows) {
        expect(row.cells).toHaveLength(CONSUMER_MATRIX_COLUMNS.length)
      }
    }
    for (const section of BUSINESS_MATRIX_SECTIONS) {
      for (const row of section.rows) {
        expect(row.cells).toHaveLength(BUSINESS_MATRIX_COLUMNS.length)
      }
    }
  })

  it("mirrors ENTITLEMENT_MATRIX quotas and seats in the business matrix", () => {
    const exportSection = BUSINESS_MATRIX_SECTIONS.find(
      (s) => s.id === "izvozi_podpora"
    )
    const quotaRow = exportSection?.rows.find((r) => r.id === "monthly_quota")
    expect(quotaRow?.cells.map((c) => ("label" in c ? c.label : ""))).toEqual([
      String(ENTITLEMENT_MATRIX.pro.monthlyReports),
      String(ENTITLEMENT_MATRIX.pro_plus.monthlyReports),
      String(ENTITLEMENT_MATRIX.studio.monthlyReports),
      "Po meri",
    ])
  })

  it("uses only --gp-* CSS tokens in CenikComparisonMatrix.tsx", () => {
    const source = fs.readFileSync(
      path.join(
        process.cwd(),
        "src/components/cenik/CenikComparisonMatrix.tsx"
      ),
      "utf8"
    )
    expect(source).not.toMatch(
      /bg-slate-|bg-stone-|text-gray-|#[0-9a-fA-F]{3,6}\b/
    )
  })
})
