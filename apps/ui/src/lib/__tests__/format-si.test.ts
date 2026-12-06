import { describe, expect, it } from "vitest"

import {
  formatAreaM2,
  formatDateSI,
  formatDistanceKm,
  formatEur,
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
  })
})
