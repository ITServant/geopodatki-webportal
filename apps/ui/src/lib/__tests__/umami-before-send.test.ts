import fs from "node:fs"
import path from "node:path"
import vm from "node:vm"

import { afterEach, describe, expect, it, vi } from "vitest"

import {
  captureUmamiException,
  isDntEnabled,
  isPrivacyOptOut,
  normalizeUmamiUrl,
  scrubPiiString,
  umamiBeforeSend,
} from "@/lib/analytics"

const LAYOUT_PATH = path.resolve(__dirname, "../../app/[locale]/layout.tsx")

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
    expect(normalizeUmamiUrl("/analiza/1720/19-4")).toBe("/analiza/:ko/:st")
    expect(normalizeUmamiUrl("/sl/analiza/1720/19-4")).toBe(
      "/sl/analiza/:ko/:st"
    )
    expect(
      normalizeUmamiUrl("https://geopodatki.si/analiza/1720/19-4?foo=bar")
    ).toBe("https://geopodatki.si/analiza/:ko/:st")
    expect(normalizeUmamiUrl("analiza/1720/19-4")).toBe("/analiza/:ko/:st")
    expect(normalizeUmamiUrl("/analiza/1720/117/1")).toBe("/analiza/:ko/:st")
  })

  it("registers synchronous gpUmamiBeforeSend in <head> and normalizes parcel paths", () => {
    const layoutSrc = fs.readFileSync(LAYOUT_PATH, "utf8")
    const headMatch = layoutSrc.match(/<head>([\s\S]*?)<\/head>/)
    expect(headMatch?.[1]).toContain('id="umami-before-send"')

    const scriptMatch = layoutSrc.match(
      /const umamiBeforeSendScript = String\.raw`([^`]+)`/
    )
    expect(scriptMatch?.[1]).toBeTruthy()

    const mockWindow: {
      gpUmamiBeforeSend?: (
        type: string,
        payload: Record<string, unknown>
      ) => Record<string, unknown> | false
      umamiConfig?: { beforeSend?: unknown }
    } = {}
    // eslint-disable-next-line sonarjs/code-eval -- executes our own static inline head script in an isolated vm context
    vm.runInNewContext(scriptMatch![1]!, { window: mockWindow, URL })

    expect(typeof mockWindow.gpUmamiBeforeSend).toBe("function")
    expect(mockWindow.umamiConfig?.beforeSend).toBe(
      mockWindow.gpUmamiBeforeSend
    )

    expect(
      mockWindow.gpUmamiBeforeSend!("event", { url: "/analiza/1720/19-4" })
    ).toEqual({ url: "/analiza/:ko/:st" })
    expect(
      mockWindow.gpUmamiBeforeSend!("event", { url: "/sl/analiza/1720/19-4" })
    ).toEqual({ url: "/sl/analiza/:ko/:st" })
    expect(
      mockWindow.gpUmamiBeforeSend!("event", {
        url: "https://geopodatki.si/analiza/1720/19-4?foo=bar",
      })
    ).toEqual({ url: "https://geopodatki.si/analiza/:ko/:st" })
    expect(
      mockWindow.gpUmamiBeforeSend!("event", { url: "/obcine/ljubljana" })
    ).toEqual({ url: "/obcine/ljubljana" })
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
    expect(isDntEnabled()).toBe(false)
    captureUmamiException(new Error("boom"), "b2c_checkout")
    expect(captureException).not.toHaveBeenCalled()

    vi.stubGlobal("navigator", { globalPrivacyControl: false, doNotTrack: "1" })
    expect(isDntEnabled()).toBe(true)
    expect(isPrivacyOptOut()).toBe(true)

    vi.stubGlobal("navigator", { globalPrivacyControl: false, doNotTrack: "0" })
    expect(isDntEnabled()).toBe(false)
    expect(isPrivacyOptOut()).toBe(false)
    captureUmamiException(new Error("fail for a@b.si"), "b2c_checkout")
    expect(captureException).toHaveBeenCalledTimes(1)
    const [errArg, optsArg] = captureException.mock.calls[0]!
    expect(errArg.message).toBe("fail for [redacted-email]")
    expect(optsArg).toEqual({ tags: { feature: "b2c_checkout" } })
  })
})
