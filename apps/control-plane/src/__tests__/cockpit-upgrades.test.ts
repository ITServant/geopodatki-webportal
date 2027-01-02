import { createHash } from "node:crypto"

import { hashApiKey } from "@itservant/mod-ops"
import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { POST as replyContactPost } from "@/app/api/ops/contacts/reply/route"
import {
  generateOpsApiKey,
  getCurrentLjubljanaPeriodYm,
  UpsertLicenseSchema,
} from "@/lib/cockpit-helpers"

const mockQuery = vi.fn()
const mockAuth = vi.fn()

vi.mock("@/lib/operator-auth", () => ({
  authorizeControlPlaneOperator: (...args: unknown[]) => mockAuth(...args),
}))

vi.mock("@/lib/ops-db", () => ({
  getOpsSqlExecutor: () => ({
    query: (...args: unknown[]) => mockQuery(...args),
  }),
}))

vi.mock("@/lib/ops-request", async () => {
  const actual =
    await vi.importActual<Record<string, unknown>>("@/lib/ops-request")

  return {
    ...actual,
    verifySameOrigin: () => null,
  }
})

describe("cockpit-helpers: license validation & API key parity", () => {
  it("validates a complete B2B/B2G institutional license payload", () => {
    const parsed = UpsertLicenseSchema.safeParse({
      action: "create",
      fursTaxId: "12345678",
      status: "active",
      annual_period_start: "2027-01-01",
      annual_period_end: "2027-12-31",
      seats_cap: 15,
      monthly_reports_cap: 750,
      monthly_api_req_cap: 100000,
      purchase_order_ref: "PO-2027-42",
      ujp_eracun_ref: "UJP-2027-99",
      zjn3_threshold_cap_eur: 10000,
      tax_regime: "non_vat",
      notes: "Letna občinska licenca",
    })

    expect(parsed.success).toBe(true)
    if (parsed.success) {
      expect(parsed.data.monthly_api_req_cap).toBe(100000)
      expect(parsed.data.seats_cap).toBe(15)
    }
  })

  it("rejects license where annual_period_end <= annual_period_start", () => {
    const parsed = UpsertLicenseSchema.safeParse({
      status: "draft",
      annual_period_start: "2027-06-01",
      annual_period_end: "2027-06-01",
    })
    expect(parsed.success).toBe(false)
  })

  it("rejects invalid license status", () => {
    const parsed = UpsertLicenseSchema.safeParse({
      status: "suspended",
      annual_period_start: "2027-01-01",
      annual_period_end: "2027-12-31",
    })
    expect(parsed.success).toBe(false)
  })

  it("formats Europe/Ljubljana YYYY-MM correctly around UTC month boundary", () => {
    // 2026-12-31 23:30 UTC == 2027-01-01 00:30 CET (Europe/Ljubljana)
    const ym = getCurrentLjubljanaPeriodYm(new Date("2026-12-31T23:30:00Z"))
    expect(ym).toBe("2027-01")
  })

  it("generates API keys with exact gp_live_ prefix and SHA-256 hash parity", () => {
    const { rawKey, prefix, keyHash } = generateOpsApiKey()
    expect(rawKey).toMatch(/^gp_live_[0-9a-f]{36}$/)
    expect(prefix).toBe(rawKey.slice(0, 14))
    expect(keyHash).toBe(hashApiKey(rawKey))
    expect(keyHash).toBe(createHash("sha256").update(rawKey).digest("hex"))
  })
})

describe("POST /api/ops/contacts/reply", () => {
  const originalResendKey = process.env.RESEND_API_KEY

  beforeEach(() => {
    mockQuery.mockReset()
    mockAuth.mockReset()
    mockAuth.mockResolvedValue({
      authorized: true,
      actor: "admin@geopodatki.si",
    })
  })

  afterEach(() => {
    process.env.RESEND_API_KEY = originalResendKey
    vi.unstubAllGlobals()
  })

  it("returns 404 when contact message does not exist", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] })

    const req = new NextRequest(
      "http://localhost:3003/api/ops/contacts/reply",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          contactId: "11111111-1111-4111-8111-111111111111",
          subject: "Re: Povpraševanje",
          body: "Hvala za vaše sporočilo.",
        }),
      }
    )

    const res = await replyContactPost(req)
    expect(res.status).toBe(404)
  })

  it("sends email via Resend, logs to ops.email_delivery_log, and updates contact with valid status", async () => {
    process.env.RESEND_API_KEY = "re_test_dummy"
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ id: "msg_123" }),
    })
    vi.stubGlobal("fetch", fetchMock)

    // 1. SELECT contact
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          id: "22222222-2222-4222-8222-222222222222",
          email: "kupec@podjetje.si",
          full_name: "Ana Novak",
          internal_notes: "Prva opomba",
          status: "new",
        },
      ],
    })
    // 2. SELECT latest inbound rfc_message_id
    mockQuery.mockResolvedValueOnce({ rows: [] })
    // 3. INSERT ops.email_delivery_log
    mockQuery.mockResolvedValueOnce({ rows: [] })
    // 4. UPDATE ops.contact_message
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          id: "22222222-2222-4222-8222-222222222222",
          status: "resolved",
          replied_at: "2027-01-01T22:00:00Z",
        },
      ],
    })
    // 5. INSERT ops.contact_thread
    mockQuery.mockResolvedValueOnce({ rows: [] })

    const req = new NextRequest(
      "http://localhost:3003/api/ops/contacts/reply",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          contactId: "22222222-2222-4222-8222-222222222222",
          subject: "Re: Ponudba po meri",
          body: "Pozdravljeni Ana, pošiljamo podrobnosti ponudbe.",
        }),
      }
    )

    const res = await replyContactPost(req)
    expect(res.status).toBe(200)
    const data = (await res.json()) as {
      ok: boolean
      emailSent: boolean
      messageId: string
    }
    expect(data.ok).toBe(true)
    expect(data.emailSent).toBe(true)
    expect(data.messageId).toBe("msg_123")

    // Verify Resend call used support sender
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [, fetchInit] = fetchMock.mock.calls[0] as [string, RequestInit]
    const sentPayload = JSON.parse(String(fetchInit.body)) as {
      from: string
      to: string[]
      subject: string
    }
    expect(sentPayload.from).toBe(
      "Geopodatki.si Podpora <podpora@geopodatki.si>"
    )
    expect(sentPayload.to).toEqual(["kupec@podjetje.si"])

    // Verify DB log and valid status ('resolved', NOT invalid 'replied')
    expect(mockQuery).toHaveBeenCalledTimes(5)
    const logSql = String(mockQuery.mock.calls[2]?.[0] ?? "")
    expect(logSql).toContain("ops.email_delivery_log")
    const updateSql = String(mockQuery.mock.calls[3]?.[0] ?? "")
    expect(updateSql).toContain("status = 'resolved'")
    expect(updateSql).toContain("replied_at = now()")
    const updatedNotes = String(mockQuery.mock.calls[3]?.[1]?.[1] ?? "")
    expect(updatedNotes).toContain("Prva opomba")
    expect(updatedNotes).toContain("Re: Ponudba po meri")
  })

  it("returns 503 and does not resolve contact when RESEND_API_KEY is missing", async () => {
    delete process.env.RESEND_API_KEY
    // 1. SELECT contact
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          id: "33333333-3333-4333-8333-333333333333",
          email: "kupec@podjetje.si",
          full_name: "Ana Novak",
          internal_notes: null,
          status: "new",
        },
      ],
    })
    // 2. SELECT latest inbound rfc_message_id
    mockQuery.mockResolvedValueOnce({ rows: [] })
    // 3. email_delivery_log insert for skipped/no-key mode
    mockQuery.mockResolvedValueOnce({ rows: [] })

    const req = new NextRequest(
      "http://localhost:3003/api/ops/contacts/reply",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          contactId: "33333333-3333-4333-8333-333333333333",
          subject: "Re: Brez ključa",
          body: "Testno sporočilo.",
        }),
      }
    )

    const res = await replyContactPost(req)
    expect(res.status).toBe(503)
    const data = (await res.json()) as { error?: string }
    expect(data.error).toContain("RESEND_API_KEY")
    const updateCalls = mockQuery.mock.calls.filter((c) =>
      String(c[0] ?? "").includes("UPDATE ops.contact_message")
    )
    expect(updateCalls).toHaveLength(0)
  })
})
