import { afterEach, describe, expect, it, vi } from "vitest"

import {
  captureUmamiException,
  isPrivacyOptOut,
  normalizeUmamiUrl,
  scrubPiiString,
  umamiBeforeSend,
} from "@/lib/analytics"

describe("Umami v3.5+ beforeSend, URL anonymization & error capture", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("normalizes dynamic parcel URLs and strips query/hash", () => {
    expect(
      normalizeUmamiUrl(
        "https://geopodatki.si/analiza/1728/123-4?order=abc&token=xyz#details"
      )
    ).toBe("https://geopodatki.si/analiza/:ko/:st")
    expect(
      normalizeUmamiUrl("https://geopodatki.si/sl/povzetek/2636/500?foo=bar")
    ).toBe("https://geopodatki.si/sl/povzetek/:ko/:st")
    expect(normalizeUmamiUrl("/analiza/1728/999#top")).toBe("/analiza/:ko/:st")
  })

  it("preserves public SEO and marketing routes while stripping query/hash", () => {
    expect(
      normalizeUmamiUrl(
        "https://geopodatki.si/obcine/ljubljana?utm_source=test"
      )
    ).toBe("https://geopodatki.si/obcine/ljubljana")
    expect(normalizeUmamiUrl("/cenik?tab=podjetja")).toBe("/cenik")
    expect(normalizeUmamiUrl("/legalizacija#faq")).toBe("/legalizacija")
    expect(normalizeUmamiUrl("/kako-deluje")).toBe("/kako-deluje")
  })

  it("scrubs accidental email, SI tax ID, and token patterns", () => {
    expect(
      scrubPiiString(
        "User janez@example.si tax SI12345678 tok_abcdefghijklmnop"
      )
    ).toBe("User [redacted-email] tax [redacted-taxid] [redacted-token]")
  })

  it("umamiBeforeSend normalizes URLs and scrubs nested event payloads", () => {
    const out = umamiBeforeSend("event", {
      url: "https://geopodatki.si/analiza/1728/456?email=a@b.si",
      referrer: "https://geopodatki.si/povzetek/1728/456?session_id=1",
      data: {
        message: "Failed for buyer@example.si with SI87654321",
      },
    })
    expect(out).toEqual({
      url: "https://geopodatki.si/analiza/:ko/:st",
      referrer: "https://geopodatki.si/povzetek/:ko/:st",
      data: {
        message: "Failed for [redacted-email] with [redacted-taxid]",
      },
    })
  })

  it("enforces GPC and DNT opt-out in isPrivacyOptOut and captureUmamiException", () => {
    const captureException = vi.fn()
    vi.stubGlobal("window", { umami: { track: vi.fn(), captureException } })
    vi.stubGlobal("navigator", { globalPrivacyControl: true })

    expect(isPrivacyOptOut()).toBe(true)
    captureUmamiException(new Error("boom"), "b2c_checkout")
    expect(captureException).not.toHaveBeenCalled()

    vi.stubGlobal("navigator", { globalPrivacyControl: false, doNotTrack: "0" })
    expect(isPrivacyOptOut()).toBe(false)
    captureUmamiException(new Error("fail for a@b.si"), "b2c_checkout")
    expect(captureException).toHaveBeenCalledTimes(1)
    const [errArg, optsArg] = captureException.mock.calls[0]!
    expect(errArg.message).toBe("fail for [redacted-email]")
    expect(optsArg).toEqual({ tags: { feature: "b2c_checkout" } })
  })
})
