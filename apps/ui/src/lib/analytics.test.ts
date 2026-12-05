import { afterEach, describe, expect, it, vi } from "vitest"

import { trackEvent } from "./analytics"
import {
  CLIENT_MIRROR_COOKIE_NAME,
  DEFAULT_CONSENT,
  resetConsent,
  setConsent,
} from "./cookie-consent"

describe("consent-gated analytics", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("does not dispatch when analytics consent is not granted", () => {
    const trackMock = vi.fn()
    let cookieStore = ""

    vi.stubGlobal("window", {
      umami: { track: trackMock },
      dispatchEvent: vi.fn(),
    })
    vi.stubGlobal("document", {
      get cookie() {
        return cookieStore
      },
      set cookie(val: string) {
        cookieStore = val
      },
    })

    setConsent(DEFAULT_CONSENT)
    expect(trackEvent({ name: "cta_click", props: { slot: "hero" } })).toBe(
      false
    )
    expect(trackMock).not.toHaveBeenCalled()
  })

  it("dispatches PII-free events when analytics consent is granted", () => {
    const trackMock = vi.fn()
    let cookieStore = `${CLIENT_MIRROR_COOKIE_NAME}=${encodeURIComponent(
      JSON.stringify({ essential: true, analytics: true, marketing: false })
    )}`

    vi.stubGlobal("window", {
      umami: { track: trackMock },
      dispatchEvent: vi.fn(),
    })
    vi.stubGlobal("document", {
      get cookie() {
        return cookieStore
      },
      set cookie(val: string) {
        cookieStore = val
      },
    })

    expect(trackEvent({ name: "cta_click", props: { slot: "hero" } })).toBe(
      true
    )
    expect(trackMock).toHaveBeenCalledWith("cta_click", { slot: "hero" })

    resetConsent()
  })
})
