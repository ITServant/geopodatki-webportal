import { readFileSync } from "node:fs"
import path from "node:path"

import { normalizeSiTaxNumber } from "@itservant/mod-ops"
import { describe, expect, it } from "vitest"

import { classifyPisrsAlert } from "../../../../control-plane/src/lib/pisrs-alert"
import {
  canCreateApiKeys,
  formatGroupedRfReference,
  isAbandonedPendingCardOrder,
} from "../account-entitlements"

describe("Batch 3: /racun, Admin Console & Security Hardening", () => {
  describe("Mod11 Slovenian tax ID validation", () => {
    it("rejects invalid Mod11 checksum 12345678", () => {
      expect(() => normalizeSiTaxNumber("12345678", "SI")).toThrow(/Mod11/i)
      expect(() => normalizeSiTaxNumber("SI12345678", "SI")).toThrow(/Mod11/i)
    })

    it("accepts valid Mod11 tax number 41827295 with or without SI prefix", () => {
      expect(normalizeSiTaxNumber("41827295", "SI")).toBe("41827295")
      expect(normalizeSiTaxNumber("SI41827295", "SI")).toBe("41827295")
      expect(normalizeSiTaxNumber("si 4182 7295", "SI")).toBe("41827295")
    })
  })

  describe("API key entitlement & /racun helpers", () => {
    it("unlocks X-API-Key creation for Pro, Pro+, and Studio subscriptions", () => {
      expect(canCreateApiKeys("pro")).toBe(true)
      expect(canCreateApiKeys("pro_plus")).toBe(true)
      expect(canCreateApiKeys("studio")).toBe(true)
      expect(canCreateApiKeys("free")).toBe(false)
      expect(canCreateApiKeys(null)).toBe(false)
    })

    it("groups RF payment reference into 4-character blocks", () => {
      expect(formatGroupedRfReference("RF430000000000001234")).toBe(
        "RF43 0000 0000 0000 1234"
      )
    })

    it("detects abandoned pending Stripe card sessions older than 60 min", () => {
      const nowMs = Date.parse("2026-12-21T12:00:00.000Z")
      expect(
        isAbandonedPendingCardOrder(
          {
            paymentMethod: "card",
            paymentState: "pending",
            createdAt: "2026-12-21T10:30:00.000Z",
          },
          nowMs
        )
      ).toBe(true)
      expect(
        isAbandonedPendingCardOrder(
          {
            paymentMethod: "card",
            paymentState: "pending",
            createdAt: "2026-12-21T11:30:00.000Z",
          },
          nowMs
        )
      ).toBe(false)
      expect(
        isAbandonedPendingCardOrder(
          {
            paymentMethod: "bank_transfer",
            paymentState: "pending",
            createdAt: "2026-12-21T09:00:00.000Z",
          },
          nowMs
        )
      ).toBe(false)
    })
  })

  describe("PISRS alert classification", () => {
    it("classifies HTTP 404 and fetch failures as FETCH_ERROR (not LAW_CHANGED)", () => {
      expect(classifyPisrsAlert("PISRS check failed: PISRS HTTP 404")).toBe(
        "FETCH_ERROR"
      )
      expect(classifyPisrsAlert("PISRS HTTP 503 Service Unavailable")).toBe(
        "FETCH_ERROR"
      )
    })

    it("returns NONE when no legislative change occurred", () => {
      expect(classifyPisrsAlert("Brez sprememb: Gradbeni zakon (GZ-1)")).toBe(
        "NONE"
      )
      expect(classifyPisrsAlert(null)).toBe("NONE")
    })

    it("returns LAW_CHANGED for actual legislative diffs", () => {
      expect(
        classifyPisrsAlert(
          "SPREMEMBA ZAKONODAJE: Gradbeni zakon (GZ-1) (ZAKO8244:2026-12-01:active)"
        )
      ).toBe("LAW_CHANGED")
    })
  })

  describe("Legal 308 redirects configuration", () => {
    it("declares permanent 308 redirects for /pogoji-poslovanja and /zasebnost", () => {
      const configPath = path.resolve(__dirname, "../../../next.config.mjs")
      const configSrc = readFileSync(configPath, "utf8")

      expect(configSrc).toContain('source: "/pogoji-poslovanja"')
      expect(configSrc).toContain('destination: "/pravno/pogoji"')
      expect(configSrc).toContain('source: "/zasebnost"')
      expect(configSrc).toContain('destination: "/pravno/zasebnost"')
      expect(configSrc).toContain("statusCode: 308")
    })
  })
})
