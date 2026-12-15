import { describe, expect, it } from "vitest"

import { isMestnaObcinaOpnSupported } from "../format-si"

describe("isMestnaObcinaOpnSupported", () => {
  it("recognizes all 12 mestne občine regardless of prefix or case", () => {
    const supported = [
      "Celje",
      "Mestna občina Celje",
      "Koper",
      "KOPER - CAPODISTRIA",
      "Mestna občina Kranj",
      "Krško",
      "krsko",
      "ljubljana",
      "Mestna občina Ljubljana",
      "Maribor",
      "Murska Sobota",
      "Nova Gorica",
      "Novo mesto",
      "Ptuj",
      "Slovenj Gradec",
      "Velenje",
    ]

    for (const name of supported) {
      expect(isMestnaObcinaOpnSupported(name)).toBe(true)
    }
  })

  it("returns false for non-mestne občine and empty inputs", () => {
    expect(isMestnaObcinaOpnSupported("Domžale")).toBe(false)
    expect(isMestnaObcinaOpnSupported("Občina Šenčur")).toBe(false)
    expect(isMestnaObcinaOpnSupported("Kamnik")).toBe(false)
    expect(isMestnaObcinaOpnSupported("")).toBe(false)
    expect(isMestnaObcinaOpnSupported(null)).toBe(false)
    expect(isMestnaObcinaOpnSupported(undefined)).toBe(false)
  })
})
