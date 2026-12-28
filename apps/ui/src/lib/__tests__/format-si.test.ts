import { describe, expect, it } from "vitest"

import {
  formatAreaGroupedM2,
  formatAreaM2,
  formatBuildingsCountSl,
  formatDateSI,
  formatDecimalGroupedSI,
  formatDistanceKm,
  formatEur,
  formatEurInt,
  formatEurRangeSI,
  formatIntSI,
  formatTempC,
  formatTime24,
} from "../format-si"

describe("format-si", () => {
  it("formats dates in dd. mm. yyyy format", () => {
    expect(formatDateSI("2026-12-06T09:05:00+01:00")).toBe("06. 12. 2026")
  })

  it("formats 24-hour time", () => {
    expect(formatTime24("2026-12-06T16:07:00+01:00")).toMatch(/^\d{2}:07$/)
  })

  it("formats area in m² with Slovenian decimal comma", () => {
    expect(formatAreaM2(648)).toBe("648 m²")
    expect(formatAreaM2(1420.5)).toBe("1420,5 m²")
    expect(formatAreaM2(14_200.5)).toBe("14.200,5 m²")
  })

  it("formats distances under and over 1000 m", () => {
    expect(formatDistanceKm(450)).toBe("450 m")
    expect(formatDistanceKm(1250)).toBe("1,25 km")
  })

  it("formats temperature in °C", () => {
    expect(formatTempC(21.5)).toBe("21,5 °C")
  })

  it("formats currency in EUR", () => {
    expect(formatEur(49.9)).toBe("49,90 €")
    expect(formatEurInt(6500)).toBe("6.500 €")
    expect(formatEurRangeSI(6500, 16000)).toBe("6.500 € – 16.000 €")
  })

  it("formats integers, grouped decimals, and areas with strict sl-SI thousands separators", () => {
    expect(formatIntSI(1234)).toBe("1.234")
    expect(formatIntSI(3600)).toBe("3.600")
    expect(formatDecimalGroupedSI(113, 1)).toBe("113,0")
    expect(formatDecimalGroupedSI(1234.5, 1)).toBe("1.234,5")
    expect(formatAreaGroupedM2(1420)).toBe("1.420 m²")
    expect(formatAreaGroupedM2(1420.5)).toBe("1.420,5 m²")
  })

  it("formats building counts with proper Slovenian declension", () => {
    expect(formatBuildingsCountSl(1)).toBe("1 stavba")
    expect(formatBuildingsCountSl(2)).toBe("2 stavbi")
    expect(formatBuildingsCountSl(3)).toBe("3 stavbe")
    expect(formatBuildingsCountSl(4)).toBe("4 stavbe")
    expect(formatBuildingsCountSl(5)).toBe("5 stavb")
    expect(formatBuildingsCountSl(11)).toBe("11 stavb")
    expect(formatBuildingsCountSl(12)).toBe("12 stavb")
    expect(formatBuildingsCountSl(101)).toBe("101 stavba")
    expect(formatBuildingsCountSl(102)).toBe("102 stavbi")
  })
})
