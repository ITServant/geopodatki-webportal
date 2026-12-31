import { createHmac } from "node:crypto"

import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mockGetSessionSSR = vi.fn()
const mockAppQuery = vi.fn()
const mockTxExecute = vi.fn()
const mockPutObjectBuffer = vi.fn().mockResolvedValue(true)
const mockDeleteObjectKey = vi.fn().mockResolvedValue(true)

vi.mock("@/lib/auth", () => ({
  getSessionSSR: (...args: unknown[]) => mockGetSessionSSR(...args),
}))

vi.mock("@/lib/s3-storage", async (importOriginal) => {
  const actual = await importOriginal<typeof S3StorageMod>()

  return {
    ...actual,
    putObjectBuffer: (...args: unknown[]) => mockPutObjectBuffer(...args),
    deleteObjectKey: (...args: unknown[]) => mockDeleteObjectKey(...args),
  }
})

vi.mock("@repo/db", () => ({
  getAppDb: () => ({
    $client: {
      query: (...args: unknown[]) => mockAppQuery(...args),
      connect: async () => ({
        query: (...args: unknown[]) => mockAppQuery(...args),
        release: () => {},
      }),
    },
    transaction: async (
      fn: (tx: { execute: typeof mockTxExecute }) => Promise<unknown>
    ) => fn({ execute: mockTxExecute }),
  }),
  sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({
    strings,
    values,
  }),
}))

import { POST as brandPost } from "@/app/api/account/brand/route"
import { POST as deleteAccountPost } from "@/app/api/account/delete/route"
import { POST as webhookPost } from "@/app/api/checkout/webhook/route"
import type * as S3StorageMod from "@/lib/s3-storage"

const PNG_MAGIC = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
])

function buildBrandRequest(form: FormData) {
  return new NextRequest("http://localhost/api/account/brand", {
    method: "POST",
    body: form,
  })
}

describe("Sprint S32: Partner Brand, Persistent Stripe Webhooks & GDPR Delete", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.DATABASE_URL_APP = "postgres://test:test@localhost:5432/app"
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_secret_123456"
    delete process.env.STRIPE_SECRET_KEY
  })

  it("rejects free/pro with 403, rejects SVG and >512KB with 400, and saves co_brand / white_label", async () => {
    mockGetSessionSSR.mockResolvedValue({ user: { id: "u-1" } })

    // 1. Free tier -> 403
    mockAppQuery
      .mockResolvedValueOnce({ rows: [] }) // canWriteCompanyBrand
      .mockResolvedValueOnce({ rows: [] }) // resolveBrandTier
    const fdFree = new FormData()
    fdFree.set("displayName", "Biro")
    const rFree = await brandPost(buildBrandRequest(fdFree))
    expect(rFree.status).toBe(403)

    // 2. Pro tier -> 403
    mockAppQuery
      .mockResolvedValueOnce({ rows: [] }) // canWriteCompanyBrand
      .mockResolvedValueOnce({ rows: [{ sku: "b2b_pro_monthly" }] })
    const rPro = await brandPost(buildBrandRequest(fdFree))
    expect(rPro.status).toBe(403)

    // 3. Pro+ with SVG -> 400
    mockAppQuery
      .mockResolvedValueOnce({ rows: [] }) // canWriteCompanyBrand
      .mockResolvedValueOnce({
        rows: [{ sku: "b2b_pro_plus_monthly" }],
      })
    const fdSvg = new FormData()
    fdSvg.set("displayName", "Biro Pro+")
    fdSvg.set(
      "logo",
      new File(["<svg><script>alert(1)</script></svg>"], "evil.svg", {
        type: "image/svg+xml",
      })
    )
    const rSvg = await brandPost(buildBrandRequest(fdSvg))
    expect(rSvg.status).toBe(400)

    // 4. Pro+ with > 512 KB -> 400
    mockAppQuery
      .mockResolvedValueOnce({ rows: [] }) // canWriteCompanyBrand
      .mockResolvedValueOnce({
        rows: [{ sku: "b2b_pro_plus_monthly" }],
      })
    const bigBuf = new Uint8Array(600_000)
    bigBuf.set(PNG_MAGIC, 0)
    const fdBig = new FormData()
    fdBig.set("displayName", "Biro Pro+")
    fdBig.set("logo", new File([bigBuf], "big.png", { type: "image/png" }))
    const rBig = await brandPost(buildBrandRequest(fdBig))
    expect(rBig.status).toBe(400)

    // 5. Pro+ valid PNG -> forces co_brand even if white_label requested
    mockAppQuery
      .mockResolvedValueOnce({ rows: [] }) // canWriteCompanyBrand
      .mockResolvedValueOnce({ rows: [{ sku: "b2b_pro_plus_monthly" }] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: "b-1",
            mode: "co_brand",
            display_name: "Biro Pro+",
            subtitle: null,
            footer_contact: null,
            accent_hex: "#B4532A",
            logo_s3_key: "brands/u-1/logo.png",
            logo_mime: "image/png",
            logo_bytes: PNG_MAGIC.byteLength,
            updated_at: "2026-12-08T03:00:00Z",
          },
        ],
      })
    const fdProPlus = new FormData()
    fdProPlus.set("displayName", "Biro Pro+")
    fdProPlus.set("mode", "white_label")
    fdProPlus.set(
      "logo",
      new File([PNG_MAGIC], "logo.png", { type: "image/png" })
    )
    const rProPlus = await brandPost(buildBrandRequest(fdProPlus))
    expect(rProPlus.status).toBe(200)
    const jProPlus = (await rProPlus.json()) as {
      brand: { mode: string }
    }
    expect(jProPlus.brand.mode).toBe("co_brand")
    expect(mockPutObjectBuffer).toHaveBeenCalledWith(
      "brands/u-1/logo.png",
      expect.any(Uint8Array),
      "image/png"
    )

    // 6. Studio valid PNG -> allows white_label
    mockAppQuery
      .mockResolvedValueOnce({ rows: [] }) // canWriteCompanyBrand
      .mockResolvedValueOnce({ rows: [{ sku: "b2b_studio_monthly" }] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: "b-2",
            mode: "white_label",
            display_name: "Studio X",
            subtitle: null,
            footer_contact: null,
            accent_hex: "#0F7352",
            logo_s3_key: "brands/u-1/logo.png",
            logo_mime: "image/png",
            logo_bytes: PNG_MAGIC.byteLength,
            updated_at: "2026-12-08T03:00:00Z",
          },
        ],
      })
    const fdStudio = new FormData()
    fdStudio.set("displayName", "Studio X")
    fdStudio.set("mode", "white_label")
    fdStudio.set("accentHex", "#0F7352")
    const rStudio = await brandPost(buildBrandRequest(fdStudio))
    expect(rStudio.status).toBe(200)
    const jStudio = (await rStudio.json()) as {
      brand: { mode: string }
    }
    expect(jStudio.brand.mode).toBe("white_label")
  })

  it("deduplicates Stripe webhook events persistently via ops.stripe_webhook_event", async () => {
    const seenEvents = new Map<string, string>()
    let orderPaid = false
    mockAppQuery.mockImplementation(
      async (text: string, params?: unknown[]) => {
        if (text.includes("INSERT INTO ops.stripe_webhook_event")) {
          const eventId = String(params?.[0] ?? "")
          const existingStatus = seenEvents.get(eventId)
          if (existingStatus) return { rows: [{ status: existingStatus }] }
          seenEvents.set(eventId, "received")

          return { rows: [{ status: "received" }] }
        }
        if (text.includes("UPDATE ops.stripe_webhook_event")) {
          const eventId = String(params?.[0] ?? "")
          seenEvents.set(eventId, "processed")

          return { rows: [] }
        }
        if (text.includes("FROM ops.order_ext o")) {
          return {
            rows: [
              {
                order_id: String(params?.[0] ?? ""),
                user_id: null,
                company_id: null,
                parcel_eid: null,
                payment_method: "card",
                payment_state: orderPaid ? "paid" : "pending",
                stripe_session_id: null,
                email_sent_at: null,
                is_test_mode: true,
                amount_charged_cents: 1990,
                unit_amount_cents: 1990,
                buyer_email: null,
                sku: "bundle_pdf_dxf",
              },
            ],
          }
        }
        if (text.includes("INSERT INTO ops.payment_event")) {
          return { rows: [{ id: 1 }] }
        }
        if (
          text.includes("UPDATE ops.order_ext") &&
          text.includes("SET payment_state = 'paid'")
        ) {
          orderPaid = true

          return { rows: [{ order_id: String(params?.[0] ?? "") }] }
        }

        return { rows: [] }
      }
    )

    const body = JSON.stringify({
      id: "evt_s32_dedupe_1",
      type: "checkout.session.completed",
      data: {
        object: {
          payment_status: "paid",
          customer: "cus_123",
          subscription: "sub_123",
          metadata: { order_id: "00000000-0000-4000-8000-000000000001" },
        },
      },
    })
    const ts = Math.floor(Date.now() / 1000)
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET ?? ""
    const sig = createHmac("sha256", webhookSecret)
      .update(`${String(ts)}.${body}`)
      .digest("hex")

    const req1 = new NextRequest("http://localhost/api/checkout/webhook", {
      method: "POST",
      headers: { "stripe-signature": `t=${String(ts)},v1=${sig}` },
      body,
    })
    const res1 = await webhookPost(req1)
    expect(res1.status).toBe(200)
    const j1 = (await res1.json()) as { fulfilled?: boolean }
    expect(j1.fulfilled).toBe(true)

    const req2 = new NextRequest("http://localhost/api/checkout/webhook", {
      method: "POST",
      headers: { "stripe-signature": `t=${String(ts)},v1=${sig}` },
      body,
    })
    const res2 = await webhookPost(req2)
    expect(res2.status).toBe(200)
    const j2 = (await res2.json()) as { deduplicated?: boolean }
    expect(j2.deduplicated).toBe(true)
  })

  it("enforces exact confirmText and executes GDPR erasure transaction + S3 logo delete", async () => {
    mockGetSessionSSR.mockResolvedValue({ user: { id: "u-gdpr-1" } })

    const badRes = await deleteAccountPost(
      new NextRequest("http://localhost/api/account/delete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ confirmText: "wrong text" }),
      })
    )
    expect(badRes.status).toBe(400)
    expect(mockTxExecute).not.toHaveBeenCalled()

    const executedSql: string[] = []
    mockTxExecute.mockImplementation(
      async (q: { strings: TemplateStringsArray }) => {
        const joined = q.strings.join(" ")
        executedSql.push(joined)
        if (joined.includes("DELETE FROM ops.partner_brand")) {
          return { rows: [{ logo_s3_key: "brands/u-gdpr-1/logo.png" }] }
        }

        return { rows: [] }
      }
    )

    const okRes = await deleteAccountPost(
      new NextRequest("http://localhost/api/account/delete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ confirmText: "IZBRIŠI MOJ RAČUN" }),
      })
    )
    expect(okRes.status).toBe(200)
    expect(executedSql.some((s) => s.includes("UPDATE ops.api_key"))).toBe(true)
    expect(
      executedSql.some((s) => s.includes("DELETE FROM ops.saved_parcel"))
    ).toBe(true)
    expect(executedSql.some((s) => s.includes("UPDATE ops.order_ext"))).toBe(
      true
    )
    expect(executedSql.some((s) => s.includes('DELETE FROM "user"'))).toBe(true)
    expect(mockDeleteObjectKey).toHaveBeenCalledWith("brands/u-gdpr-1/logo.png")
  })
})
