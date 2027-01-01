import { readFileSync } from "node:fs"
import path from "node:path"

import { afterEach, describe, expect, it, vi } from "vitest"

import {
  firePurchaseCompletedOnce,
  getPurchaseBeaconStorageKey,
} from "@/components/analytics/PurchaseCompletedBeacon"
import { trackUmamiEvent } from "@/lib/umami"

const UI_ROOT = path.join(process.cwd(), "src")

function readUi(relPath: string): string {
  return readFileSync(path.join(UI_ROOT, relPath), "utf8")
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("Sprint I6: Slovenian sweep, Umami privacy parity & purchase_completed beacon", () => {
  it("trackUmamiEvent honors DNT and GPC opt-out signals", () => {
    const track = vi.fn()

    vi.stubGlobal("window", { umami: { track }, doNotTrack: "1" })
    vi.stubGlobal("navigator", { doNotTrack: "1" })
    trackUmamiEvent("test_dnt", { sku: "pdf_report" })
    expect(track).not.toHaveBeenCalled()

    vi.stubGlobal("window", { umami: { track } })
    vi.stubGlobal("navigator", { globalPrivacyControl: true })
    trackUmamiEvent("test_gpc", { sku: "pdf_report" })
    expect(track).not.toHaveBeenCalled()

    vi.stubGlobal("window", { umami: { track } })
    vi.stubGlobal("navigator", { globalPrivacyControl: false })
    trackUmamiEvent("test_allowed", { sku: "pdf_report" })
    expect(track).toHaveBeenCalledWith("test_allowed", { sku: "pdf_report" })
  })

  it("PurchaseCompletedBeacon deduplicates via sessionStorage key gp_umami_purchase_<orderId>", () => {
    const store = new Map<string, string>()
    const sessionStorage = {
      getItem: vi.fn((k: string) => store.get(k) ?? null),
      setItem: vi.fn((k: string, v: string) => {
        store.set(k, v)
      }),
    }
    const track = vi.fn()
    vi.stubGlobal("window", { umami: { track }, sessionStorage })
    vi.stubGlobal("navigator", { globalPrivacyControl: false })

    const orderId = "ord_12345"
    expect(getPurchaseBeaconStorageKey(orderId)).toBe(
      "gp_umami_purchase_ord_12345"
    )

    expect(firePurchaseCompletedOnce(orderId, "bundle_pdf_dxf")).toBe(true)
    expect(track).toHaveBeenCalledTimes(1)
    expect(track).toHaveBeenCalledWith("checkout_complete", {
      sku: "bundle_pdf_dxf",
      flow: "b2c",
    })
    expect(sessionStorage.setItem).toHaveBeenCalledWith(
      "gp_umami_purchase_ord_12345",
      "1"
    )

    // Second call with the same orderId must be a no-op
    expect(firePurchaseCompletedOnce(orderId, "bundle_pdf_dxf")).toBe(false)
    expect(track).toHaveBeenCalledTimes(1)

    // Missing orderId or sku must be a no-op
    expect(firePurchaseCompletedOnce(null, "bundle_pdf_dxf")).toBe(false)
    expect(firePurchaseCompletedOnce("ord_999", null)).toBe(false)
  })

  it("all 8 high-priority forms include noValidate", () => {
    const singleFormFiles = [
      "app/[locale]/(marcom)/kontakt/_components/KontaktFormClient.tsx",
      "app/[locale]/(marcom)/narocilo/b2b/_components/B2bCheckoutClient.tsx",
      "app/[locale]/(marcom)/partnerji/_components/PartnerjiClient.tsx",
      "app/[locale]/(marcom)/predlogi/_components/PredlogiFormClient.tsx",
    ]
    for (const rel of singleFormFiles) {
      const src = readUi(rel)
      expect(src, `${rel} must contain noValidate`).toMatch(
        /<form[^>]*noValidate/
      )
    }

    const racunSrc = readUi(
      "app/[locale]/(marcom)/racun/_components/RacunClient.tsx"
    )
    const racunMatches = racunSrc.match(/<form[^>]*noValidate/g) ?? []
    expect(racunMatches.length).toBeGreaterThanOrEqual(4)
  })

  it("removes all 7 production English UI strings", () => {
    expect(
      readUi("components/elementary/BlockErrorBoundary.tsx")
    ).not.toContain('aria-label="Dismiss"')
    expect(readUi("components/elementary/forms/ContactForm.tsx")).not.toContain(
      'aria-label="contact-message"'
    )
    expect(
      readUi("components/elementary/forms/NewsletterForm.tsx")
    ).not.toContain('aria-label="email"')
    expect(
      readUi("components/elementary/forms/NewsletterForm.tsx")
    ).not.toContain('aria-label="Submit form"')
    expect(
      readUi("components/page-builder/single-types/navbar/MobileNavigation.tsx")
    ).not.toContain('aria-label="Close menu"')
    expect(
      readUi(
        "components/page-builder/single-types/navbar/NavbarMobileControls.tsx"
      )
    ).not.toContain('aria-label="Toggle menu"')
    expect(
      readUi(
        "app/[locale]/auth/strapi-oauth/[provider]/_components/OAuthProvider.tsx"
      )
    ).not.toContain("Missing access_token from Strapi redirect")
  })
})
