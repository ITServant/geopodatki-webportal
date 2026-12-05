import { describe, expect, it } from "vitest"

import { CrmContextDrawer } from "../CrmContextDrawer.js"

describe("CrmContextDrawer", () => {
  it("renders null when allowUi is false (zero DOM, zero empty skeleton)", () => {
    const result = CrmContextDrawer({
      capability: {
        moduleId: "crm",
        allowUi: false,
        state: "mounted_gated",
      },
      contactName: "Janez Novak",
      primaryEmail: "janez@example.com",
    })

    expect(result).toBeNull()
  })

  it("renders drawer content when allowUi is true", () => {
    const result = CrmContextDrawer({
      capability: {
        moduleId: "crm",
        allowUi: true,
        state: "mounted_active",
      },
      contactName: "Janez Novak",
      primaryEmail: "janez@example.com",
    })

    expect(result).not.toBeNull()
  })
})
