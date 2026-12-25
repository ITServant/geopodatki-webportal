import fs from "node:fs"
import path from "node:path"

import { afterEach, describe, expect, it, vi } from "vitest"

import { trackUmamiEvent } from "@/lib/umami"

const UI_ROOT = path.resolve(__dirname, "../../..")

describe("Sprint I5: /legalizacija shell, /kako-deluje layer order, Slovenian validation & Umami helper", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("wraps /legalizacija in MarcomHeader and MarcomFooter with max-w-[1440px] shell", () => {
    const pageSource = fs.readFileSync(
      path.join(UI_ROOT, "src/app/[locale]/(marcom)/legalizacija/page.tsx"),
      "utf8"
    )
    expect(pageSource).toContain("<MarcomHeader />")
    expect(pageSource).toContain("<MarcomFooter />")
    expect(pageSource).toContain("max-w-[1440px]")
    expect(pageSource).toContain("px-4")
    expect(pageSource).toContain("sm:px-6")
    expect(pageSource).toContain("lg:px-8")
  })

  it("removes 01–05 numeric prefixes and reverses layer cards to match the isometric stack top-to-bottom", () => {
    const xraySource = fs.readFileSync(
      path.join(
        UI_ROOT,
        "src/app/[locale]/(marcom)/kako-deluje/_components/InteractiveParcelXray.tsx"
      ),
      "utf8"
    )
    expect(xraySource).not.toContain("{layer.code}")
    expect(xraySource).not.toContain("activeLayerMeta.code")
    expect(xraySource).not.toContain("`0${String(id)}`")
    expect(xraySource).toContain("[...XRAY_LAYERS].reverse().map")
    expect(xraySource).toContain('trackUmamiEvent("kako_deluje_intent_select"')
    expect(xraySource).toContain('trackUmamiEvent("kako_deluje_sample_click"')
  })

  it("adds noValidate and Slovenian inline validation error to Gz1cAlertForm", () => {
    const formSource = fs.readFileSync(
      path.join(
        UI_ROOT,
        "src/app/[locale]/(marcom)/legalizacija/_components/Gz1cAlertForm.tsx"
      ),
      "utf8"
    )
    expect(formSource).toContain("noValidate")
    expect(formSource).toContain("Prosimo, vnesite veljaven e-poštni naslov.")
    expect(formSource).toContain(
      "Za prijavo je potrebno soglasje za obdelavo e-poštnega naslova."
    )
    expect(formSource).toContain(
      'trackUmamiEvent("legalizacija_gz1c_alert_signup")'
    )
  })

  it("wires Umami events into LegalizacijaWizard and AnalizaUnlockClient", () => {
    const wizardSource = fs.readFileSync(
      path.join(
        UI_ROOT,
        "src/app/[locale]/(marcom)/legalizacija/_components/LegalizacijaWizard.tsx"
      ),
      "utf8"
    )
    expect(wizardSource).toContain(
      'trackUmamiEvent("legalizacija_wizard_step1_complete"'
    )
    expect(wizardSource).toContain(
      'trackUmamiEvent("legalizacija_wizard_complete"'
    )

    const analizaSource = fs.readFileSync(
      path.join(
        UI_ROOT,
        "src/app/[locale]/(marcom)/analiza/[ko]/[st]/_components/AnalizaUnlockClient.tsx"
      ),
      "utf8"
    )
    expect(analizaSource).toContain('trackUmamiEvent("analiza_checkout_start"')
    expect(analizaSource).toContain('trackUmamiEvent("analiza_promo_expand"')
  })

  it("trackUmamiEvent is a safe no-op when window.umami is missing and forwards when present", () => {
    vi.stubGlobal("window", {})
    expect(() => trackUmamiEvent("test_event", { ok: true })).not.toThrow()

    const track = vi.fn()
    vi.stubGlobal("window", { umami: { track } })
    trackUmamiEvent("kako_deluje_intent_select", { intent: "nakup" })
    expect(track).toHaveBeenCalledWith("kako_deluje_intent_select", {
      intent: "nakup",
    })

    const throwingTrack = vi.fn(() => {
      throw new Error("boom")
    })
    vi.stubGlobal("window", { umami: { track: throwingTrack } })
    expect(() => trackUmamiEvent("test_error")).not.toThrow()
  })
})
