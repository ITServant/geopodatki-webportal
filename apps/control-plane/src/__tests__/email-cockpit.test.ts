import { createHmac } from "node:crypto"

import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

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

import { POST as replyContactPost } from "@/app/api/ops/contacts/reply/route"
import {
  collectReferenceIds,
  POST as inboundEmailPost,
} from "@/app/api/v1/ingest/inbound-email/route"
import { POST as resendWebhookPost } from "@/app/api/v1/webhooks/resend/route"

function signSvix(
  secret: string,
  id: string,
  timestamp: string,
  rawBody: string
): string {
  const clean = secret.startsWith("whsec_") ? secret.slice(6) : secret
  // eslint-disable-next-line unicorn/prefer-uint8array-base64 -- Node 22/24 compat
  const key = Buffer.from(clean, "base64")
  const sig = createHmac("sha256", key)
    .update(`${id}.${timestamp}.${rawBody}`)
    .digest("base64")

  return `v1,${sig}`
}

describe("POST /api/v1/ingest/inbound-email", () => {
  const origSecret = process.env.INBOUND_EMAIL_WEBHOOK_SECRET

  beforeEach(() => {
    mockQuery.mockReset()
  })

  afterEach(() => {
    process.env.INBOUND_EMAIL_WEBHOOK_SECRET = origSecret
  })

  it("fails closed with 503 when secret is unset and 401 when invalid", async () => {
    delete process.env.INBOUND_EMAIL_WEBHOOK_SECRET
    const req503 = new NextRequest(
      "https://admin.geopodatki.si/api/v1/ingest/inbound-email",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      }
    )
    expect((await inboundEmailPost(req503)).status).toBe(503)

    process.env.INBOUND_EMAIL_WEBHOOK_SECRET = "super-secret-token-123"
    const req401 = new NextRequest(
      "https://admin.geopodatki.si/api/v1/ingest/inbound-email",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer wrong-token",
        },
        body: JSON.stringify({}),
      }
    )
    expect((await inboundEmailPost(req401)).status).toBe(401)
  })

  it("deduplicates by rfc_message_id", async () => {
    process.env.INBOUND_EMAIL_WEBHOOK_SECRET = "super-secret-token-123"
    mockQuery.mockResolvedValueOnce({
      rows: [
        { id: "thr-1", contact_id: "00000000-0000-4000-8000-000000000001" },
      ],
    })

    const req = new NextRequest(
      "https://admin.geopodatki.si/api/v1/ingest/inbound-email",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer super-secret-token-123",
        },
        body: JSON.stringify({
          messageId: "<dup-msg@example.com>",
          fromEmail: "stranka@primer.si",
          toEmail: "info@geopodatki.si",
          subject: "Pozdrav",
          text: "Duplicirano sporočilo",
        }),
      }
    )

    const res = await inboundEmailPost(req)
    expect(res.status).toBe(200)
    const data = (await res.json()) as { ok: boolean; deduplicated: boolean }
    expect(data.ok).toBe(true)
    expect(data.deduplicated).toBe(true)
  })

  it("matches existing ticket by In-Reply-To and reopens it", async () => {
    process.env.INBOUND_EMAIL_WEBHOOK_SECRET = "super-secret-token-123"
    // 1. Dedupe check -> none
    mockQuery.mockResolvedValueOnce({ rows: [] })
    // 2. Match in ops.contact_thread by rfc_message_id
    mockQuery.mockResolvedValueOnce({
      rows: [{ contact_id: "12345678-0000-4000-8000-000000000001" }],
    })
    // 3. UPDATE ops.contact_message (reopen + unread_count + 1)
    mockQuery.mockResolvedValueOnce({ rows: [] })
    // 4. INSERT ops.contact_thread
    mockQuery.mockResolvedValueOnce({ rows: [] })

    const req = new NextRequest(
      "https://admin.geopodatki.si/api/v1/ingest/inbound-email",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer super-secret-token-123",
        },
        body: JSON.stringify({
          messageId: "<reply-2@example.com>",
          inReplyTo: "<gp-orig@geopodatki.si>",
          fromEmail: "kupec@podjetje.si",
          toEmail: "racuni@geopodatki.si",
          subject: "Re: Predračun",
          text: "Hvala, potrjujemo plačilo.",
        }),
      }
    )

    const res = await inboundEmailPost(req)
    expect(res.status).toBe(200)
    const data = (await res.json()) as {
      ok: boolean
      createdNew: boolean
      contactId: string
      receivedOn: string
    }
    expect(data.ok).toBe(true)
    expect(data.createdNew).toBe(false)
    expect(data.contactId).toBe("12345678-0000-4000-8000-000000000001")
    expect(data.receivedOn).toBe("racuni@geopodatki.si")

    const updateSql = String(mockQuery.mock.calls[2]?.[0] ?? "")
    expect(updateSql).toContain("unread_count = unread_count + 1")
    expect(updateSql).toContain("THEN 'new'")
  })

  it("matches existing ticket by [#GP-xxxxxxxx] subject tag when In-Reply-To is missing", async () => {
    process.env.INBOUND_EMAIL_WEBHOOK_SECRET = "super-secret-token-123"
    // 1. Dedupe check -> none
    mockQuery.mockResolvedValueOnce({ rows: [] })
    // 2. Tag match in ops.contact_message
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: "abcdef12-3456-4789-8000-000000000001" }],
    })
    // 3. UPDATE ops.contact_message
    mockQuery.mockResolvedValueOnce({ rows: [] })
    // 4. INSERT ops.contact_thread
    mockQuery.mockResolvedValueOnce({ rows: [] })

    const req = new NextRequest(
      "https://admin.geopodatki.si/api/v1/ingest/inbound-email",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer super-secret-token-123",
        },
        body: JSON.stringify({
          messageId: "<tag-reply@example.com>",
          fromEmail: "stranka@primer.si",
          toEmail: "podpora@geopodatki.si",
          subject: "Re: Vprašanje [#GP-abcdef12]",
          text: "Še eno vprašanje.",
        }),
      }
    )

    const res = await inboundEmailPost(req)
    expect(res.status).toBe(200)
    const data = (await res.json()) as {
      ok: boolean
      createdNew: boolean
      contactId: string
    }
    expect(data.ok).toBe(true)
    expect(data.createdNew).toBe(false)
    expect(data.contactId).toBe("abcdef12-3456-4789-8000-000000000001")
  })

  it("ignores @geopodatki.si self-sender, MAILER-DAEMON@, and Auto-Submitted: auto-replied", async () => {
    process.env.INBOUND_EMAIL_WEBHOOK_SECRET = "super-secret-token-123"
    const cases = [
      {
        name: "self-sender",
        body: {
          fromEmail: "podpora@geopodatki.si",
          toEmail: "podpora@geopodatki.si",
          subject: "Novo sporočilo s kontaktnega obrazca",
          text: "alert",
        },
        expectedReason: "internal_self_sender",
      },
      {
        name: "mailer-daemon",
        body: {
          fromEmail: "MAILER-DAEMON@mx.example.com",
          toEmail: "podpora@geopodatki.si",
          subject: "Undelivered Mail Returned to Sender",
          text: "bounce",
        },
        expectedReason: "bounce_sender:mailer-daemon",
      },
      {
        name: "auto-submitted",
        body: {
          fromEmail: "stranka@primer.si",
          toEmail: "info@geopodatki.si",
          subject: "Out of Office",
          text: "Odsoten sem.",
          autoSubmitted: "auto-replied",
        },
        expectedReason: "auto_submitted:auto-replied",
      },
    ]

    for (const c of cases) {
      const req = new NextRequest(
        "https://admin.geopodatki.si/api/v1/ingest/inbound-email",
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: "Bearer super-secret-token-123",
          },
          body: JSON.stringify(c.body),
        }
      )
      const res = await inboundEmailPost(req)
      expect(res.status, c.name).toBe(200)
      const data = (await res.json()) as {
        ok: boolean
        ignored: boolean
        reason: string
      }
      expect(data.ok, c.name).toBe(true)
      expect(data.ignored, c.name).toBe(true)
      expect(data.reason, c.name).toBe(c.expectedReason)
    }
    expect(mockQuery).not.toHaveBeenCalled()
  })

  it("collectReferenceIds emits both angle-bracketed and stripped variants", () => {
    const ids = collectReferenceIds(
      "<reply-1@geopodatki.si>",
      "plain-2@example.com <ref-3@example.com>"
    )
    expect(ids).toContain("<reply-1@geopodatki.si>")
    expect(ids).toContain("reply-1@geopodatki.si")
    expect(ids).toContain("<plain-2@example.com>")
    expect(ids).toContain("plain-2@example.com")
    expect(ids).toContain("<ref-3@example.com>")
    expect(ids).toContain("ref-3@example.com")
  })
})

describe("POST /api/v1/webhooks/resend", () => {
  const origSecret = process.env.RESEND_WEBHOOK_SECRET
  // eslint-disable-next-line unicorn/prefer-uint8array-base64 -- Node 22/24 compat
  const testSecret = `whsec_${Buffer.from("test-resend-secret-key-bytes").toString("base64")}`

  beforeEach(() => {
    mockQuery.mockReset()
  })

  afterEach(() => {
    process.env.RESEND_WEBHOOK_SECRET = origSecret
  })

  it("rejects stale timestamps (> 5 min) and invalid signatures", async () => {
    process.env.RESEND_WEBHOOK_SECRET = testSecret
    const rawBody = JSON.stringify({
      type: "email.delivered",
      data: { email_id: "em_123" },
    })
    const staleTs = String(Math.floor(Date.now() / 1000) - 600)
    const reqStale = new NextRequest(
      "https://admin.geopodatki.si/api/v1/webhooks/resend",
      {
        method: "POST",
        headers: {
          "svix-id": "msg_1",
          "svix-timestamp": staleTs,
          "svix-signature": signSvix(testSecret, "msg_1", staleTs, rawBody),
        },
        body: rawBody,
      }
    )
    expect((await resendWebhookPost(reqStale)).status).toBe(401)

    const freshTs = String(Math.floor(Date.now() / 1000))
    const reqBad = new NextRequest(
      "https://admin.geopodatki.si/api/v1/webhooks/resend",
      {
        method: "POST",
        headers: {
          "svix-id": "msg_1",
          "svix-timestamp": freshTs,
          "svix-signature": "v1,invalidsignature",
        },
        body: rawBody,
      }
    )
    expect((await resendWebhookPost(reqBad)).status).toBe(401)
  })

  it("accepts valid Svix signature and updates email_delivery_log on email.delivered", async () => {
    process.env.RESEND_WEBHOOK_SECRET = testSecret
    mockQuery.mockResolvedValueOnce({ rows: [] })
    const rawBody = JSON.stringify({
      type: "email.delivered",
      created_at: "2027-01-02T09:00:00Z",
      data: { email_id: "em_delivered_1" },
    })
    const ts = String(Math.floor(Date.now() / 1000))
    const req = new NextRequest(
      "https://admin.geopodatki.si/api/v1/webhooks/resend",
      {
        method: "POST",
        headers: {
          "svix-id": "msg_ok_1",
          "svix-timestamp": ts,
          "svix-signature": signSvix(testSecret, "msg_ok_1", ts, rawBody),
        },
        body: rawBody,
      }
    )

    const res = await resendWebhookPost(req)
    expect(res.status).toBe(200)
    expect(mockQuery).toHaveBeenCalledTimes(1)
    expect(String(mockQuery.mock.calls[0]?.[0] ?? "")).toContain(
      "delivery_status = 'delivered'"
    )
  })

  it("guards email.delivery_delayed from overwriting terminal delivery states", async () => {
    process.env.RESEND_WEBHOOK_SECRET = testSecret
    mockQuery.mockResolvedValueOnce({ rows: [] })
    const rawBody = JSON.stringify({
      type: "email.delivery_delayed",
      created_at: "2027-01-02T09:05:00Z",
      data: { email_id: "em_already_delivered" },
    })
    const ts = String(Math.floor(Date.now() / 1000))
    const req = new NextRequest(
      "https://admin.geopodatki.si/api/v1/webhooks/resend",
      {
        method: "POST",
        headers: {
          "svix-id": "msg_delayed_1",
          "svix-timestamp": ts,
          "svix-signature": signSvix(testSecret, "msg_delayed_1", ts, rawBody),
        },
        body: rawBody,
      }
    )

    const res = await resendWebhookPost(req)
    expect(res.status).toBe(200)
    expect(mockQuery).toHaveBeenCalledTimes(1)
    const updateSql = String(mockQuery.mock.calls[0]?.[0] ?? "")
    expect(updateSql).toContain("delivery_status = 'delayed'")
    expect(updateSql).toContain(
      "delivery_status NOT IN ('delivered', 'bounced', 'complained')"
    )
  })
})

describe("POST /api/ops/contacts/reply (multi-address)", () => {
  const origResend = process.env.RESEND_API_KEY

  beforeEach(() => {
    mockQuery.mockReset()
    mockAuth.mockResolvedValue({
      authorized: true,
      actor: "admin@geopodatki.si",
    })
  })

  afterEach(() => {
    process.env.RESEND_API_KEY = origResend
    vi.unstubAllGlobals()
  })

  it("sends from chosen alias with Reply-To, ticket tag, Message-ID, and In-Reply-To", async () => {
    process.env.RESEND_API_KEY = "re_test_dummy"
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ id: "resend_999" }),
    })
    vi.stubGlobal("fetch", fetchMock)

    // 1. SELECT contact
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
          email: "racunovodstvo@stranka.si",
          full_name: "Računovodstvo",
          internal_notes: null,
          status: "new",
          received_on: "racuni@geopodatki.si",
          external_message_id: "<orig-in@stranka.si>",
        },
      ],
    })
    // 2. SELECT latest inbound rfc_message_id
    mockQuery.mockResolvedValueOnce({
      rows: [{ rfc_message_id: "<latest-in@stranka.si>" }],
    })
    // 3. INSERT ops.email_delivery_log
    mockQuery.mockResolvedValueOnce({ rows: [] })
    // 4. UPDATE ops.contact_message
    mockQuery.mockResolvedValueOnce({
      rows: [
        { id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee", status: "in_progress" },
      ],
    })
    // 5. INSERT ops.contact_thread
    mockQuery.mockResolvedValueOnce({ rows: [] })

    const req = new NextRequest(
      "https://admin.geopodatki.si/api/ops/contacts/reply",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          contactId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
          subject: "Vprašanje glede računa",
          body: "Pošiljamo pojasnilo.",
          nextStatus: "in_progress",
        }),
      }
    )

    const res = await replyContactPost(req)
    expect(res.status).toBe(200)
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    const sent = JSON.parse(String(init.body)) as {
      from: string
      reply_to: string
      subject: string
      headers: Record<string, string>
    }
    expect(sent.from).toBe("Geopodatki.si Računi <racuni@geopodatki.si>")
    expect(sent.reply_to).toBe("racuni@geopodatki.si")
    expect(sent.subject).toContain("[#GP-aaaaaaaa]")
    expect(sent.headers["Message-ID"]).toMatch(/^<gp-.+@geopodatki\.si>$/)
    expect(sent.headers["In-Reply-To"]).toBe("<latest-in@stranka.si>")
  })
})
