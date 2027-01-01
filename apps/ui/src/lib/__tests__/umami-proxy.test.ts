import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()

  return {
    ...actual,
    connection: vi.fn().mockResolvedValue(undefined),
  }
})

import { POST as recordPost } from "@/app/u/api/record/route"
import { POST as sendPost } from "@/app/u/api/send/route"
import { GET as recorderConfigGet } from "@/app/u/api/websites/[websiteId]/recorder/route"
import { buildUmamiForwardHeaders, resolveVisitorIp } from "@/lib/umami-proxy"

describe("umami-proxy IP & geo header forwarding", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    delete process.env.UMAMI_INTERNAL_URL
    delete process.env.UMAMI_UPSTREAM_URL
  })

  it("resolves IP in order: cf-connecting-ip -> x-real-ip -> first x-forwarded-for", () => {
    expect(
      resolveVisitorIp(
        new Headers({
          "cf-connecting-ip": "198.51.100.1",
          "x-real-ip": "203.0.113.5",
          "x-forwarded-for": "192.0.2.1, 10.0.0.1",
        })
      )
    ).toBe("198.51.100.1")

    expect(
      resolveVisitorIp(
        new Headers({
          "x-real-ip": "203.0.113.5",
          "x-forwarded-for": "192.0.2.1, 10.0.0.1",
        })
      )
    ).toBe("203.0.113.5")

    expect(
      resolveVisitorIp(
        new Headers({
          "x-forwarded-for": "192.0.2.1, 10.0.0.1",
        })
      )
    ).toBe("192.0.2.1")
  })

  it("forwards IP and Cloudflare geo headers in buildUmamiForwardHeaders", () => {
    const req = new NextRequest("https://geopodatki.si/u/api/send", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "user-agent": "Mozilla/5.0",
        "accept-language": "sl-SI,sl;q=0.9",
        "cf-connecting-ip": "198.51.100.42",
        "cf-ipcountry": "SI",
        "cf-region-code": "061",
        "cf-ipcity": "Ljubljana",
      },
      body: JSON.stringify({ type: "event" }),
    })

    const headers = buildUmamiForwardHeaders(req)
    expect(headers["X-Real-IP"]).toBe("198.51.100.42")
    expect(headers["CF-Connecting-IP"]).toBe("198.51.100.42")
    expect(headers["X-Forwarded-For"]).toBe("198.51.100.42")
    expect(headers["CF-IPCountry"]).toBe("SI")
    expect(headers["CF-Region-Code"]).toBe("061")
    expect(headers["CF-IPCity"]).toBe("Ljubljana")
    expect(headers["User-Agent"]).toBe("Mozilla/5.0")
  })

  it("/u/api/send forwards resolved IP & geo headers to UMAMI_INTERNAL_URL", async () => {
    process.env.UMAMI_INTERNAL_URL = "http://stats-umami:3000"
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("{}", { status: 200 }))

    const req = new NextRequest("https://geopodatki.si/u/api/send", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "203.0.113.9, 10.0.0.2",
        "cf-ipcountry": "SI",
        "cf-region-code": "061",
        "cf-ipcity": "Ljubljana",
      },
      body: JSON.stringify({ type: "event" }),
    })

    const res = await sendPost(req)
    expect(res.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe("http://stats-umami:3000/api/send")
    const forwarded = init?.headers as Record<string, string>
    expect(forwarded["X-Real-IP"]).toBe("203.0.113.9")
    expect(forwarded["CF-IPCountry"]).toBe("SI")
    expect(forwarded["CF-Region-Code"]).toBe("061")
    expect(forwarded["CF-IPCity"]).toBe("Ljubljana")
  })

  it("/u/api/record returns 503 cleanly when UMAMI_INTERNAL_URL is unset", async () => {
    const req = new NextRequest("https://geopodatki.si/u/api/record", {
      method: "POST",
      body: JSON.stringify({}),
    })
    const res = await recordPost(req)
    expect(res.status).toBe(503)
  })

  it("/u/api/record forwards resolved IP & geo headers to UMAMI_INTERNAL_URL", async () => {
    process.env.UMAMI_INTERNAL_URL = "http://stats-umami:3000"
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response('{"ok":true}', { status: 200 }))

    const req = new NextRequest("https://geopodatki.si/u/api/record", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "cf-connecting-ip": "198.51.100.7",
        "cf-ipcountry": "DE",
      },
      body: JSON.stringify({ events: [] }),
    })

    const res = await recordPost(req)
    expect(res.status).toBe(200)
    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe("http://stats-umami:3000/api/record")
    const forwarded = init?.headers as Record<string, string>
    expect(forwarded["X-Real-IP"]).toBe("198.51.100.7")
    expect(forwarded["CF-IPCountry"]).toBe("DE")
  })

  it("forwards x-umami-cache, x-umami-website-id, and x-umami-hostname headers", () => {
    const req = new NextRequest("https://geopodatki.si/u/api/record", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-umami-cache": "cache-token-123",
        "x-umami-website-id": "5a5cceec-8c12-495f-b3a8-d0e2c55c6d54",
        "x-umami-hostname": "geopodatki.si",
      },
      body: JSON.stringify({}),
    })

    const headers = buildUmamiForwardHeaders(req)
    expect(headers["x-umami-cache"]).toBe("cache-token-123")
    expect(headers["x-umami-website-id"]).toBe(
      "5a5cceec-8c12-495f-b3a8-d0e2c55c6d54"
    )
    expect(headers["x-umami-hostname"]).toBe("geopodatki.si")
  })

  it("/u/api/websites/:id/recorder validates id, handles unset URL, and proxies config", async () => {
    const validId = "5a5cceec-8c12-495f-b3a8-d0e2c55c6d54"
    const req = new NextRequest(
      `https://geopodatki.si/u/api/websites/${validId}/recorder`
    )

    const badRes = await recorderConfigGet(req, {
      params: Promise.resolve({ websiteId: "../bad-id" }),
    })
    expect(badRes.status).toBe(400)

    const unsetRes = await recorderConfigGet(req, {
      params: Promise.resolve({ websiteId: validId }),
    })
    expect(unsetRes.status).toBe(503)

    process.env.UMAMI_INTERNAL_URL = "http://stats-umami:3000"
    const payload = JSON.stringify({
      enabled: true,
      replayEnabled: true,
      heatmapEnabled: true,
      sampleRate: 0.15,
      heatmapSampleRate: 0.15,
    })
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(payload, { status: 200 }))

    const okRes = await recorderConfigGet(req, {
      params: Promise.resolve({ websiteId: validId }),
    })
    expect(okRes.status).toBe(200)
    expect(await okRes.text()).toBe(payload)
    expect(fetchMock).toHaveBeenCalledWith(
      `http://stats-umami:3000/api/websites/${validId}/recorder`,
      expect.objectContaining({ cache: "no-store" })
    )
  })
})
