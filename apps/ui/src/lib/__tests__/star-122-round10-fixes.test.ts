import fs from "node:fs"
import path from "node:path"

import { renderEmailTemplate } from "@itservant/mod-ops"
import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { signUnsubscribeToken } from "@/lib/email-unsubscribe"
import {
  activateInvitedMemberships,
  isTokenExpiredUtc,
  resolveSafeCallbackPath,
} from "@/lib/magic-link-utils"

const mockDbExecute = vi.fn()
vi.mock("@repo/db", () => ({
  getAppDb: () => ({
    execute: (...args: unknown[]) => mockDbExecute(...args),
  }),
  sql: Object.assign(
    (strings: TemplateStringsArray, ...values: unknown[]) => ({
      strings,
      values,
    }),
    {
      raw: (text: string) => ({ raw: text }),
    }
  ),
}))

vi.mock("@/lib/env-vars", () => ({
  getEnvVar: (key: string) =>
    key === "DATABASE_URL_APP"
      ? "postgres://test:test@localhost:5432/app"
      : undefined,
}))

// In-memory single-use token store for testing GET (non-consuming) -> POST (consuming) -> replay POST (rejected)
const mockTokens = new Map<
  string,
  { email: string; expiresAt: string; consumed: boolean }
>()

vi.mock("@/lib/auth", () => ({
  auth: {},
  getSessionSSR: vi.fn().mockResolvedValue(null),
}))

vi.mock("better-auth/next-js", () => ({
  toNextJsHandler: () => ({
    GET: async (req: Request) => {
      const url = new URL(req.url)
      if (!url.pathname.endsWith("/magic-link/verify")) {
        return new Response(null, { status: 404 })
      }
      const token = url.searchParams.get("token") ?? ""
      const callbackURL = url.searchParams.get("callbackURL") ?? "/racun"
      const record = mockTokens.get(token)
      if (!record || record.consumed || isTokenExpiredUtc(record.expiresAt)) {
        const errUrl = new URL(callbackURL, url.origin)
        errUrl.searchParams.set("error", "INVALID_TOKEN")

        return new Response(null, {
          status: 302,
          headers: { location: errUrl.href },
        })
      }
      record.consumed = true
      const dest = new URL(callbackURL, url.origin)
      const headers = new Headers({ location: dest.href })
      headers.append(
        "set-cookie",
        "__Secure-app.session_token=test-session-token; Path=/; HttpOnly; SameSite=Lax"
      )

      return new Response(null, { status: 302, headers })
    },
    POST: async () => Response.json({ status: true }, { status: 200 }),
  }),
}))

const UI_ROOT = path.resolve(__dirname, "../../..")

describe("STAR-122 — Round 10 QA regression tests", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockTokens.clear()
  })

  describe("Issue #15 — Magic link scanner safety, UTC expiry & invited activation", () => {
    it("GET does NOT consume token; POST consumes once and sets session cookie; replay POST fails", async () => {
      const { GET, POST } = await import("@/app/api/auth/[...all]/route")
      const futureDate = new Date(Date.now() + 15 * 60 * 1000)
      mockTokens.set("tok-invited-123", {
        email: "povabljen@example.si",
        expiresAt: futureDate.toISOString(),
        consumed: false,
      })

      // Step 1: Email scanner / prefetcher hits GET
      const getReq = new NextRequest(
        "https://geopodatki.si/api/auth/magic-link/verify?token=tok-invited-123&callbackURL=%2Fracun",
        { method: "GET" }
      )
      const getRes = await GET(getReq)
      expect(getRes.status).toBe(302)
      expect(getRes.headers.get("location")).toContain("/sl/prijava/potrditev")
      expect(getRes.headers.get("cache-control")).toBe("no-store")
      expect(getRes.headers.get("referrer-policy")).toBe("no-referrer")
      expect(mockTokens.get("tok-invited-123")?.consumed).toBe(false)

      // Step 2: User clicks confirmation button -> POST
      const formData = new FormData()
      formData.set("token", "tok-invited-123")
      formData.set("callbackURL", "/racun")
      const postReq = new NextRequest(
        "https://geopodatki.si/api/auth/magic-link/verify",
        {
          method: "POST",
          body: formData,
        }
      )
      const postRes = await POST(postReq)
      expect(postRes.status).toBe(303)
      expect(postRes.headers.get("location")).toContain("/racun")
      expect(postRes.headers.get("set-cookie")).toContain("session_token=")
      expect(mockTokens.get("tok-invited-123")?.consumed).toBe(true)

      // Step 3: Replay POST must fail
      const replayForm = new FormData()
      replayForm.set("token", "tok-invited-123")
      replayForm.set("callbackURL", "/racun")
      const replayReq = new NextRequest(
        "https://geopodatki.si/api/auth/magic-link/verify",
        {
          method: "POST",
          body: replayForm,
        }
      )
      const replayRes = await POST(replayReq)
      expect(replayRes.status).toBe(303)
      expect(replayRes.headers.get("location")).toContain(
        "/sl/prijava/potrditev?error=invalid"
      )
    })

    it("POST rejects expired magic-link token", async () => {
      const { POST } = await import("@/app/api/auth/[...all]/route")
      const pastDate = new Date(Date.now() - 1000)
      mockTokens.set("tok-expired", {
        email: "povabljen@example.si",
        expiresAt: pastDate.toISOString(),
        consumed: false,
      })

      const postReq = new NextRequest(
        "https://geopodatki.si/api/auth/magic-link/verify",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            token: "tok-expired",
            callbackURL: "/racun",
          }),
        }
      )
      const res = await POST(postReq)
      expect(res.status).toBe(400)
    })

    it("isTokenExpiredUtc compares timestamps strictly in UTC (no CET/CEST shift)", () => {
      const now = new Date("2026-12-30T14:00:00Z")
      // 30 minutes in the future in UTC, even without trailing Z
      expect(isTokenExpiredUtc("2026-12-30 14:30:00", now)).toBe(false)
      expect(isTokenExpiredUtc("2026-12-30T14:30:00Z", now)).toBe(false)
      // 1 minute in the past in UTC
      expect(isTokenExpiredUtc("2026-12-30 13:59:00", now)).toBe(true)
      expect(isTokenExpiredUtc("2026-12-30T13:59:00Z", now)).toBe(true)
      // CET explicit offset (+01:00): 14:59+01:00 == 13:59Z (expired)
      expect(isTokenExpiredUtc("2026-12-30T14:59:00+01:00", now)).toBe(true)
      // Missing / invalid
      expect(isTokenExpiredUtc(null, now)).toBe(true)
      expect(isTokenExpiredUtc("not-a-date", now)).toBe(true)
    })

    it("activateInvitedMemberships transitions invited (povabljen) members to active and logs audit", async () => {
      const query = vi
        .fn()
        .mockResolvedValueOnce({
          rows: [{ id: "mem-1", company_id: "comp-1", role: "member" }],
        })
        .mockResolvedValueOnce({ rows: [] })

      const count = await activateInvitedMemberships(
        { query },
        { userId: "user-1", email: "  Povabljen@Example.si " }
      )
      expect(count).toBe(1)
      expect(query).toHaveBeenCalledTimes(2)
      expect(String(query.mock.calls[0]?.[0])).toContain("status = 'invited'")
      expect(query.mock.calls[0]?.[1]).toEqual([
        "user-1",
        "povabljen@example.si",
      ])
    })

    it("resolveSafeCallbackPath blocks open-redirect prefixes", () => {
      expect(resolveSafeCallbackPath("/racun")).toBe("/racun")
      expect(resolveSafeCallbackPath("//evil.example")).toBe("/racun")
      expect(resolveSafeCallbackPath(String.raw`/\evil.example`)).toBe("/racun")
      expect(resolveSafeCallbackPath("https://evil.example")).toBe("/racun")
    })
  })

  describe("Issue #11 — GZ-1C unsubscribe UX & email-scanner safety", () => {
    it("odjava/page.tsx uses 'Nazaj na legalizacijo' and does not mutate on GET", () => {
      const src = fs.readFileSync(
        path.join(UI_ROOT, "src/app/[locale]/(marcom)/odjava/page.tsx"),
        "utf8"
      )
      expect(src).toContain("Nazaj na legalizacijo")
      expect(src).not.toContain("Nazaj na /legalizacija")
      expect(src).not.toContain("suppressUnsubscribedEmail")
      expect(src).toContain('method="POST"')
      expect(src).toContain('action="/api/email/unsubscribe"')
      expect(src).toContain("Potrdi odjavo")
    })

    it("GET /api/email/unsubscribe does NOT mutate DB; POST with redirect=1 mutates and redirects", async () => {
      const { GET, POST } = await import("@/app/api/email/unsubscribe/route")
      const validToken = signUnsubscribeToken("scanner-safe@example.si")

      // GET must NOT touch DB
      const getReq = new NextRequest(
        `http://localhost:3000/api/email/unsubscribe?token=${encodeURIComponent(validToken)}`,
        { method: "GET" }
      )
      const getRes = await GET(getReq)
      expect(getRes.status).toBe(200)
      const getHtml = await getRes.text()
      expect(getHtml).toContain("Potrdi odjavo")
      expect(getHtml).toContain("Nazaj na legalizacijo")
      expect(getHtml).not.toContain("Nazaj na /legalizacija")
      expect(mockDbExecute).not.toHaveBeenCalled()

      // POST from /odjava confirmation form mutates DB and redirects to ?status=done
      mockDbExecute.mockResolvedValueOnce({ rows: [] })
      const params = new URLSearchParams({
        token: validToken,
        redirect: "1",
      })
      const formBody = params.toString()
      const postReq = new NextRequest(
        "http://localhost:3000/api/email/unsubscribe",
        {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: formBody,
        }
      )
      const postRes = await POST(postReq)
      expect(postRes.status).toBe(303)
      expect(postRes.headers.get("location")).toContain(
        "/sl/odjava?status=done"
      )
      expect(mockDbExecute).toHaveBeenCalledTimes(1)
    })
  })

  describe("Issue #10 — Order confirmation emails list all merged parcels", () => {
    it("renders all merged parcel numbers with sl-SI area formatting for B2C and B2B", () => {
      const b2c = renderEmailTemplate({
        template: "order_confirmed_b2c",
        orderId: "6b7ec3b4-1111-2222-3333-444455556666",
        amountEurCents: 2990,
        koId: 1720,
        parcelNumbers: ["700", "686", "699"],
        totalAreaM2: 1250,
        pdfUrl: "https://geopodatki.si/analiza/1720/700",
      })
      expect(b2c.text).toContain("k.o. 1720 · parcele 700, 686, 699")
      expect(b2c.text).toContain("1.250 m²")
      expect(b2c.html).toContain("700, 686, 699")

      const b2b = renderEmailTemplate({
        template: "order_confirmed_b2b",
        orderId: "6b7ec3b4-1111-2222-3333-444455556666",
        amountEurCents: 3990,
        companyName: "Test d.o.o.",
        taxNumber: "12345678",
        parcelNumbers: ["700", "686", "699"],
      })
      expect(b2b.text).toContain("Parcele: 700, 686, 699.")
      expect(b2b.html).toContain("Parcele: 700, 686, 699.")
    })

    it("keeps single-parcel confirmation email wording clean and unchanged", () => {
      const single = renderEmailTemplate({
        template: "order_confirmed_b2c",
        orderId: "6b7ec3b4-1111-2222-3333-444455556666",
        amountEurCents: 1990,
        parcelLabel: "k.o. 1720 · parcela 700",
        pdfUrl: "https://geopodatki.si/analiza/1720/700",
      })
      expect(single.text).toContain(
        "Obravnavana nepremičnina: k.o. 1720 · parcela 700."
      )
      expect(single.text).not.toContain("Parcele:")
      expect(single.text).not.toContain("Obravnavane nepremičnine:")
    })
  })
})
