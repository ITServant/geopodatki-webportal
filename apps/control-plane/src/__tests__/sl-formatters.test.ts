import { describe, expect, it } from "vitest"

import {
  formatArchetypeLabelSl,
  formatDbTableLabelSl,
  formatEntitlementModeSl,
  formatHealthStatusSl,
  formatJobStatusSl,
  formatModuleLabelSl,
  formatOrderStatusSl,
  formatPisrsAlertLabelSl,
  shortenUuid,
} from "@/lib/sl-formatters"

describe("sl-formatters (Sprint 1B localization helpers)", () => {
  it("translates archetype codes including HISA and NONE", () => {
    expect(formatArchetypeLabelSl("HISA")).toBe("Hiša")
    expect(formatArchetypeLabelSl("hisa")).toBe("Hiša")
    expect(formatArchetypeLabelSl("STANOVANJE")).toBe("Stanovanje")
    expect(formatArchetypeLabelSl("NONE")).toBe("Brez")
    expect(formatArchetypeLabelSl("CUSTOM_TYPE")).toBe("CUSTOM_TYPE")
    expect(formatArchetypeLabelSl(null)).toBe("—")
  })

  it("translates service health statuses", () => {
    expect(formatHealthStatusSl("healthy")).toBe("Zdravo")
    expect(formatHealthStatusSl("ok")).toBe("V redu")
    expect(formatHealthStatusSl("degraded")).toBe("Oslabljeno")
    expect(formatHealthStatusSl("down")).toBe("Nedosegljivo")
    expect(formatHealthStatusSl("error")).toBe("Napaka")
    expect(formatHealthStatusSl(undefined)).toBe("Neznano")
  })

  it("translates lowercase module tags", () => {
    expect(formatModuleLabelSl("consent")).toBe("Soglasja")
    expect(formatModuleLabelSl("forms")).toBe("Obrazci")
    expect(formatModuleLabelSl("billing")).toBe("Zaračunavanje")
    expect(formatModuleLabelSl("cadastre")).toBe("Kataster")
    expect(formatModuleLabelSl("custom_mod")).toBe("custom_mod")
    expect(formatModuleLabelSl("")).toBe("—")
  })

  it("translates job queue and ETL statuses", () => {
    expect(formatJobStatusSl("pending")).toBe("V vrsti")
    expect(formatJobStatusSl("processing")).toBe("V teku")
    expect(formatJobStatusSl("retrying")).toBe("Ponovni poskus")
    expect(formatJobStatusSl("dead_letter")).toBe("Trajna napaka")
    expect(formatJobStatusSl("swapped")).toBe("Uspešno")
    expect(formatJobStatusSl("aborted_drop")).toBe("Prekinjeno")
    expect(formatJobStatusSl(null)).toBe("—")
  })

  it("translates entitlement modes", () => {
    expect(formatEntitlementModeSl("enforced")).toBe("Uveljavljeno")
    expect(formatEntitlementModeSl("observe")).toBe("Opazovanje")
    expect(formatEntitlementModeSl("trial")).toBe("Preizkusno")
    expect(formatEntitlementModeSl(null)).toBe("—")
  })

  it("translates raw DB table identifiers to readable Slovenian labels", () => {
    expect(formatDbTableLabelSl("ops.email_delivery_log")).toBe(
      "Dnevnik dostave e-pošte"
    )
    expect(formatDbTableLabelSl("core.job_queue")).toBe("Čakalna vrsta opravil")
    expect(formatDbTableLabelSl("cadastre.dataset_snapshot")).toBe(
      "Posnetki registrov"
    )
    expect(formatDbTableLabelSl("parcel_public_view")).toBe(
      "Parcele (javni pogled)"
    )
    expect(formatDbTableLabelSl("unknown.table")).toBe("unknown.table")
    expect(formatDbTableLabelSl(null)).toBe("—")
  })

  it("translates PISRS alert kinds including NONE", () => {
    expect(formatPisrsAlertLabelSl("NONE")).toBe("Brez sprememb")
    expect(formatPisrsAlertLabelSl("NOT_CONFIGURED")).toBe("Ni nastavljeno")
    expect(formatPisrsAlertLabelSl("FETCH_ERROR")).toBe("Napaka prenosa")
    expect(formatPisrsAlertLabelSl("LAW_CHANGED")).toBe("Sprememba predpisa")
    expect(formatPisrsAlertLabelSl(undefined)).toBe("Brez sprememb")
  })

  it("shortens long UUID strings for compact display", () => {
    expect(shortenUuid("550e8400-e29b-41d4-a716-446655440000")).toBe(
      "550e8400…0000"
    )
    expect(shortenUuid("short-id")).toBe("short-id")
    expect(shortenUuid(null)).toBe("—")
  })

  it("keeps existing order status translations intact", () => {
    expect(formatOrderStatusSl("pending")).toBe("V obdelavi")
    expect(formatOrderStatusSl("dead_letter")).toBe("Napaka pošiljanja")
  })
})
