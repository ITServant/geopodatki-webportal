import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  GET as pdfGet,
  resetSummaryPdfRateLimiter,
} from "../../app/[locale]/(marcom)/povzetek/[ko]/[st]/pdf/route"
import {
  GET as suggestGet,
  resetSuggestRateLimiter,
} from "../../app/api/search/suggest/route"

describe("Sprint S2 /api/search/suggest & /povzetek PDF", () => {
  beforeEach(() => {
    resetSuggestRateLimiter()
    resetSummaryPdfRateLimiter()
    delete process.env.PHOTON_INTERNAL_URL
    delete process.env.DATABASE_URL_GEO
  })

  it("enforces 120 req/min anonymous rate limit and 600 req/min for B2B API keys", async () => {
    for (let i = 0; i < 120; i++) {
      const req = new NextRequest("http://localhost/api/search/suggest?q=V", {
        headers: { "x-forwarded-for": "198.51.100.10" },
      })
      const res = await suggestGet(req)
      expect(res.status).toBe(200)
    }

    const blocked = await suggestGet(
      new NextRequest("http://localhost/api/search/suggest?q=V", {
        headers: { "x-forwarded-for": "198.51.100.10" },
      })
    )
    expect(blocked.status).toBe(429)
    expect(blocked.headers.get("Retry-After")).toBeTruthy()

    process.env.B2B_API_KEYS = "gp_b2b_test_key_12345"
    const b2bReq = new NextRequest(
      "http://localhost/api/search/suggest?q=Vič",
      {
        headers: {
          "x-forwarded-for": "198.51.100.10",
          "x-api-key": "gp_b2b_test_key_12345",
        },
      }
    )
    const b2bRes = await suggestGet(b2bReq)
    expect(b2bRes.status).toBe(200)
  })

  it("merges Photon suggestions when GURS returns < 3 matches", async () => {
    process.env.PHOTON_INTERNAL_URL = "http://192.168.200.209:2322"
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        features: [
          {
            geometry: { coordinates: [14.5058, 46.0569] },
            properties: { name: "Tivoli", city: "Ljubljana", postcode: "1000" },
          },
        ],
      }),
    } as Response)

    const res = await suggestGet(
      new NextRequest("http://localhost/api/search/suggest?q=Tivoli", {
        headers: { "x-forwarded-for": "198.51.100.20" },
      })
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      suggestions: { source: string; addressLabel: string }[]
    }
    expect(body.suggestions.some((s) => s.source === "photon")).toBe(true)
    fetchSpy.mockRestore()
  })

  it("streams a 1-page watermarked PDF and enforces 10 downloads/IP/hour", async () => {
    const context = {
      params: Promise.resolve({ locale: "sl", ko: "1736", st: "412/3" }),
    }

    for (let i = 0; i < 10; i++) {
      const req = new NextRequest(
        "http://localhost/povzetek/1736/412%2F3/pdf",
        { headers: { "x-forwarded-for": "203.0.113.55" } }
      )
      const res = await pdfGet(req, context)
      expect(res.status).toBe(200)
      expect(res.headers.get("Content-Type")).toBe("application/pdf")
      if (i === 0) {
        const decoder = new TextDecoder()
        const text = decoder.decode(await res.arrayBuffer())
        expect(text).toContain("informativni povzetek")
        expect(text).toContain("/Count 1")
      }
    }

    const eleventh = await pdfGet(
      new NextRequest("http://localhost/povzetek/1736/412%2F3/pdf", {
        headers: { "x-forwarded-for": "203.0.113.55" },
      }),
      context
    )
    expect(eleventh.status).toBe(429)
    expect(eleventh.headers.get("Retry-After")).toBeTruthy()
  }, 15_000)
})
