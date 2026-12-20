import { afterEach, describe, expect, it, vi } from "vitest"

import { trackEvent } from "./analytics"

describe("cookieless Umami analytics (D9)", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("does not dispatch when DNT is enabled", () => {
    const trackMock = vi.fn()
    vi.stubGlobal("window", { umami: { track: trackMock } })
    vi.stubGlobal("navigator", { doNotTrack: "1" })

    expect(trackEvent({ name: "cta_click", props: { slot: "hero" } })).toBe(
      false
    )
    expect(trackMock).not.toHaveBeenCalled()
  })

  it("does not dispatch when Global Privacy Control is enabled", () => {
    const trackMock = vi.fn()
    vi.stubGlobal("window", { umami: { track: trackMock } })
    vi.stubGlobal("navigator", { globalPrivacyControl: true })

    expect(trackEvent({ name: "cta_click", props: { slot: "hero" } })).toBe(
      false
    )
    expect(trackMock).not.toHaveBeenCalled()
  })

  it("dispatches PII-free events by default when DNT/GPC are not set", () => {
    const trackMock = vi.fn()
    vi.stubGlobal("window", { umami: { track: trackMock } })
    vi.stubGlobal("navigator", {})

    expect(trackEvent({ name: "cta_click", props: { slot: "hero" } })).toBe(
      true
    )
    expect(trackMock).toHaveBeenCalledWith("cta_click", { slot: "hero" })
  })
})
