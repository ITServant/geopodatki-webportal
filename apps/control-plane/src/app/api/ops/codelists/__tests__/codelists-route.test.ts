import { describe, expect, it } from "vitest"

import { MunicipalityPreemptionPatchSchema } from "@/lib/codelists-schema"

describe("PATCH /api/ops/codelists — MunicipalityPreemptionPatchSchema", () => {
  const basePayload = {
    obcina_sifra: "054",
    has_decree: true,
    decree_title: "Odlok o predkupni pravici Mestne občine Krško",
    uradni_list_ref: "Uradni list RS, št. 12/24",
    response_days: 30,
    scope_summary_sl:
      "Zakonita predkupna pravica občine po ZUreP-3C (odzivni rok 30 dni).",
    exempts_etazna_lastnina: true,
    reviewed_by: "verified_2026-12-25",
  }

  it("rejects verified decree when uradni_list_ref is null or blank", () => {
    const resNull = MunicipalityPreemptionPatchSchema.safeParse({
      ...basePayload,
      uradni_list_ref: null,
    })
    expect(resNull.success).toBe(false)

    const resBlank = MunicipalityPreemptionPatchSchema.safeParse({
      ...basePayload,
      uradni_list_ref: " ".repeat(3),
    })
    expect(resBlank.success).toBe(false)
  })

  it("accepts valid verified decree with uradni_list_ref", () => {
    const res = MunicipalityPreemptionPatchSchema.safeParse(basePayload)
    expect(res.success).toBe(true)
  })

  it("allows pending_verification without uradni_list_ref", () => {
    const res = MunicipalityPreemptionPatchSchema.safeParse({
      ...basePayload,
      uradni_list_ref: null,
      reviewed_by: "pending_verification",
    })
    expect(res.success).toBe(true)
  })
})
