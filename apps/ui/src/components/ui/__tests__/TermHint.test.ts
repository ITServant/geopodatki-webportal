import { describe, expect, it } from "vitest"

import { SPATIAL_TERM_GLOSSARY, type SpatialTermKey } from "../TermHint"

const REQUIRED_TERMS: SpatialTermKey[] = [
  "FZ",
  "FI",
  "BTP",
  "NRP",
  "EUP",
  "OPN",
  "ZKatN",
  "ZKGJI",
  "Boniteta",
  "Urejena meja",
  "GZ-1 / GZ-1C",
]

describe("TermHint glossary", () => {
  it("contains plain-Slovenian explanations for all required spatial terms", () => {
    for (const term of REQUIRED_TERMS) {
      const entry = SPATIAL_TERM_GLOSSARY[term]
      expect(entry).toBeDefined()
      expect(entry.title.trim().length).toBeGreaterThan(3)
      expect(entry.summary.trim().length).toBeGreaterThan(20)
    }
  })
})
