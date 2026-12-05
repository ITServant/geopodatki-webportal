import { describe, expect, it } from "vitest"

import { resolveForm } from "../domain/form-branching.js"
import {
  type AnswerMap,
  FORM_SCHEMA_VERSION,
  getRegistry,
} from "../domain/form-registry.js"

describe("mod-forms Dynamic Branching & 4-State Taxonomy (P0-006)", () => {
  it("returns error on unknown registry version", () => {
    const res = resolveForm("non-existent-version", "selecting", {})
    expect(res.ok).toBe(false)
  })

  it("retrieves immutable registered schema for current version", () => {
    const reg = getRegistry(FORM_SCHEMA_VERSION)
    expect(reg.ok).toBe(true)
    if (reg.ok) {
      expect(reg.value.length).toBeGreaterThan(5)
    }
  })

  it("stage 'selecting' presents basic fields but hides offer-specific fields", () => {
    const res = resolveForm(FORM_SCHEMA_VERSION, "selecting", {})
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.value.presented).toContain("contactName")
      expect(res.value.presented).toContain("contactEmail")
      expect(res.value.presented).not.toContain("projectName")
      expect(res.value.presented).not.toContain("attachments")
    }
  })

  it("stage 'has_offer' presents offer fields", () => {
    const res = resolveForm(FORM_SCHEMA_VERSION, "has_offer", {})
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.value.presented).toContain("projectName")
      expect(res.value.presented).toContain("developer")
      expect(res.value.presented).toContain("attachments")
      // When projectName and developer are not answered, attachments is required
      expect(res.value.required).toContain("attachments")
    }
  })

  it("when projectName and developer are answered, attachments is optional", () => {
    const answers: AnswerMap = {
      projectName: { state: "answered", valueText: "Downtown Towers" },
      developer: { state: "answered", valueText: "Emaar" },
    }
    const res = resolveForm(FORM_SCHEMA_VERSION, "has_offer", answers)
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.value.presented).toContain("attachments")
      expect(res.value.required).not.toContain("attachments")
    }
  })

  it("supports 4-state answer taxonomy: answered, empty, unknown, declined", () => {
    const answers: AnswerMap = {
      contactName: { state: "answered", valueText: "Alice" },
      contactPhone: { state: "declined" },
      investmentGoal: { state: "unknown" },
      location: { state: "empty" },
    }

    const res = resolveForm(FORM_SCHEMA_VERSION, "selecting", answers)
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.value.presented).toContain("contactPhone")
      expect(res.value.presented).toContain("investmentGoal")
    }
  })
})
