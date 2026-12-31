import { createHmac } from "node:crypto"

import {
  buildArchetypeHeroKpis,
  buildDatasetProvenanceEntry,
  buildSubjectKey,
  CLASSIFIER_VERSION,
} from "@itservant/mod-cadastre"
import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mockAppQuery = vi.fn()
const mockGeoQuery = vi.fn()
let mockGeoAvailable = true

vi.mock("@/lib/auth", () => ({
  getSessionSSR: vi.fn().mockResolvedValue(null),
}))

vi.mock("@repo/db", () => ({
  getAppDb: () => ({
    $client: {
      query: mockAppQuery,
      connect: async () => ({ query: mockAppQuery, release: () => {} }),
    },
  }),
}))

vi.mock("@/lib/geo-db", () => ({
  getGeoPool: () => (mockGeoAvailable ? { query: mockGeoQuery } : null),
}))

import { GET as checkoutReturnGet } from "@/app/api/checkout/return/route"
import { POST as checkoutPost } from "@/app/api/checkout/route"
import { POST as webhookPost } from "@/app/api/checkout/webhook/route"
import { decodeBase64Bytes, sanitizePdfV4Text } from "@/lib/pdf-v4/typography"
import { reconcileOrderOnReturn } from "@/lib/reconcile-stripe-order"
import { buildReportPdfV4 } from "@/lib/unicode-analiza-pdf"

function signStripe(rawBody: string, secret: string): string {
  const ts = Math.floor(Date.now() / 1000)
  const sig = createHmac("sha256", secret)
    .update(`${String(ts)}.${rawBody}`, "utf8")
    .digest("hex")

  return `t=${String(ts)},v1=${sig}`
}

describe("S69 Sprint A: webhook retry, Deep-OPN fail-closed, and PDF v4 polish", () => {
  const origEnv = { ...process.env }

  beforeEach(() => {
    vi.clearAllMocks()
    mockGeoAvailable = true
    process.env.DATABASE_URL_APP = "postgres://local/test"
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_secret_123456"
    process.env.PAYMENT_MODE = "test"
  })

  afterEach(() => {
    process.env = { ...origEnv }
    vi.unstubAllGlobals()
  })

  it("returns 500 when webhook processing throws mid-way and succeeds on replay", async () => {
    const body = JSON.stringify({
      id: "evt_retry_1",
      type: "charge.dispute.created",
      livemode: false,
      created: Math.floor(Date.now() / 1000),
      data: {
        object: {
          id: "dp_1",
          payment_intent: "pi_1",
          metadata: { order_id: "11111111-1111-4111-8111-111111111111" },
        },
      },
    })
    const sig = signStripe(body, process.env.STRIPE_WEBHOOK_SECRET!)

    // First attempt: dedupe insert returns 'received', then payment_event lookup throws
    mockAppQuery
      .mockResolvedValueOnce({ rows: [{ status: "received" }] })
      .mockRejectedValueOnce(new Error("transient DB error"))
      .mockResolvedValueOnce({ rows: [] })

    const res1 = await webhookPost(
      new NextRequest("http://localhost:3000/api/checkout/webhook", {
        method: "POST",
        headers: { "stripe-signature": sig },
        body,
      })
    )
    expect(res1.status).toBe(500)

    // Replay: dedupe returns 'failed' (not 'processed'), then succeeds and marks 'processed'
    mockAppQuery
      .mockResolvedValueOnce({ rows: [{ status: "failed" }] })
      .mockResolvedValueOnce({
        rows: [{ order_id: "11111111-1111-4111-8111-111111111111" }],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })

    const res2 = await webhookPost(
      new NextRequest("http://localhost:3000/api/checkout/webhook", {
        method: "POST",
        headers: { "stripe-signature": sig },
        body,
      })
    )
    expect(res2.status).toBe(200)
    const json2 = (await res2.json()) as { disputed?: boolean }
    expect(json2.disputed).toBe(true)
  })

  it("checkout returns 503 when Deep-OPN eligibility is unknown (GEO DB unavailable)", async () => {
    mockGeoAvailable = false

    const req = new NextRequest("http://localhost:3000/api/checkout", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        sku: "bundle_deep_opn",
        paymentMethod: "card",
        parcelEid: "1001",
        municipality: "Mestna občina Ljubljana",
        zvpot1WaiverAccepted: true,
      }),
    })

    const res = await checkoutPost(req)
    expect(res.status).toBe(503)
  })

  it("sanitizes raw LaTeX/math tokens and renders Stran X od Y on every PDF v4 page", async () => {
    expect(sanitizePdfV4Text(String.raw`938,9 $m^{2}$ ~ \text{opomba}`)).toBe(
      "938,9 m² opomba"
    )

    const samplePng = decodeBase64Bytes(
      "iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAIAAAACUFjqAAAADklEQVR4nGP4z4AEGJG5AD3vAv8X4b0AAAAAAElFTkSuQmCC"
    )
    const built = await buildReportPdfV4({
      subjectKey: buildSubjectKey({ type: "parcel", eid: "100100000001720" }),
      archetype: "HISA",
      classifierVersion: CLASSIFIER_VERSION,
      parcelBundleHash: "",
      municipalityName: "Mestna občina Ljubljana",
      koName: "Trnovsko predmestje",
      koId: 1720,
      parcelLabel: "19/4",
      eid: "100100000001720",
      generatedAtIso: "2026-12-15",
      heroKpis: buildArchetypeHeroKpis("HISA", {
        buildableGbpM2: 200,
        existingFzPct: 20,
        regimeCount: 0,
        permitRegimeLabelSl: "Preverba po GZ-1",
      }),
      provenance: {
        GURS_KN_PARCELE: buildDatasetProvenanceEntry(
          { source: "GURS KN", as_of: "2026-12-01", cadence_days: 30 },
          new Date("2026-12-15")
        ),
      },
      regimes: [],
      mnenjedajalci: [],
      maps: [
        {
          purpose: "buildability",
          titleSl: "Karta 1: Zazidljivost",
          subtitleSl: "Površina 938,9 $m^{2}$",
          contentHash: "s69-map-1",
          cornerPillText: "19/4",
          datasetKey: "MNVP_OPN_NRP",
          rasterBytes: samplePng,
        },
      ],
      parcelAreaM2: 938.9,
      buildableAreaM2: 938.9,
      buildableRectAreaM2: 200,
      freeRectAreaM2: 120,
      fzPct: 20,
      buildings: [],
    })

    expect(built.extractedText).not.toMatch(/\$|\^\{|\\/)
    expect(built.extractedText).toContain("938,9 m²")
    const contentPages = built.pageCount - 2
    for (let p = 1; p <= contentPages; p++) {
      expect(built.extractedText).toContain(
        `Stran ${String(p)} od ${String(contentPages)}`
      )
    }
  })

  it("reconcileOrderOnReturn marks PAYMENT_MODE=test order paid and returns fresh accessToken on refresh", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_mock_123"
    process.env.BETTER_AUTH_SECRET = "test-secret-key-at-least-32-characters"
    const orderId = "33333333-3333-4333-8333-333333333333"
    const sessionId = "cs_test_a1b2c3d4"

    const orderRow = {
      order_id: orderId,
      user_id: null,
      company_id: null,
      parcel_eid: "100100000001720",
      payment_method: "card",
      payment_state: "pending",
      stripe_session_id: sessionId,
      email_sent_at: null,
      buyer_email: "kupec@example.com",
      sku: "pdf_report",
      unit_amount_cents: 1490,
      amount_charged_cents: 1490,
      is_test_mode: true,
    }

    // 1. Initial select in reconcileOrderOnReturn
    // 2. BEGIN
    // 3. SELECT ... FOR UPDATE OF o in markOrderPaid
    // 4. INSERT INTO ops.payment_event
    // 5. UPDATE ops.order_ext
    // 6. INSERT INTO ops.accounting_outbox
    // 7. SAVEPOINT + 3x core.job_queue + RELEASE SAVEPOINT
    // 8. COMMIT
    mockAppQuery
      .mockResolvedValueOnce({ rows: [orderRow] })
      .mockResolvedValueOnce({ rows: [] }) // BEGIN
      .mockResolvedValueOnce({ rows: [orderRow] }) // FOR UPDATE
      .mockResolvedValueOnce({ rows: [{ id: 1 }] }) // payment_event
      .mockResolvedValueOnce({ rows: [{ order_id: orderId }] }) // update order_ext
      .mockResolvedValueOnce({ rows: [] }) // accounting_outbox
      .mockResolvedValueOnce({ rows: [] }) // SAVEPOINT
      .mockResolvedValueOnce({ rows: [] }) // job 1
      .mockResolvedValueOnce({ rows: [] }) // job 2
      .mockResolvedValueOnce({ rows: [] }) // job 3
      .mockResolvedValueOnce({ rows: [] }) // RELEASE SAVEPOINT
      .mockResolvedValueOnce({ rows: [] }) // COMMIT

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          payment_status: "paid",
          payment_intent: "pi_test_1490",
          customer: "cus_test_1",
          livemode: false,
          currency: "eur",
          amount_total: 1490,
          metadata: { order_id: orderId },
        }),
      })
    )

    const res = await reconcileOrderOnReturn(orderId, { sessionId })
    expect(res.paid).toBe(true)
    expect(res.sku).toBe("pdf_report")
    expect(res.orderId).toBe(orderId)
    expect(res.accessToken).toBeTruthy()
    expect(
      mockAppQuery.mock.calls.some(([sql]) =>
        String(sql).includes("SET email_sent_at = now()")
      )
    ).toBe(false)

    // Refresh when already paid: markOrderPaid already enqueued email.order_paid
    // transactionally on first transition — no re-enqueue fallback (D12).
    mockAppQuery
      .mockResolvedValueOnce({
        rows: [
          {
            ...orderRow,
            payment_state: "paid",
            email_sent_at: null,
          },
        ],
      })
      .mockResolvedValue({ rows: [] })
    const refreshUnstampedRes = await reconcileOrderOnReturn(null, {
      sessionId,
    })
    expect(refreshUnstampedRes.paid).toBe(true)
    expect(
      mockAppQuery.mock.calls.some(([sql]) =>
        String(sql).includes("VALUES ('email.order_paid'")
      )
    ).toBe(false)

    // Refresh when already paid + session_id in URL -> still returns fresh accessToken
    mockAppQuery.mockResolvedValueOnce({
      rows: [
        {
          ...orderRow,
          payment_state: "paid",
          email_sent_at: "2026-12-16T21:00:00Z",
        },
      ],
    })
    const refreshRes = await reconcileOrderOnReturn(null, { sessionId })
    expect(refreshRes.paid).toBe(true)
    expect(refreshRes.orderId).toBe(orderId)
    expect(refreshRes.accessToken).toBeTruthy()
  })

  it("checkout sets checkout=success, order, and session_id in success_url across single-parcel SKUs", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_mock_123"
    process.env.APP_PUBLIC_URL = "https://geopodatki.si"

    for (const sku of [
      "pdf_report",
      "bundle_pdf_dxf",
      "dxf_only",
      "bundle_deep_opn",
    ] as const) {
      vi.clearAllMocks()

      let capturedBody = ""
      vi.stubGlobal(
        "fetch",
        vi.fn().mockImplementation(async (_url, init) => {
          capturedBody = String((init as RequestInit)?.body ?? "")

          return {
            ok: true,
            json: async () => ({
              id: "cs_test_created",
              url: "https://checkout.stripe.com/c/pay/cs_test_created",
            }),
          }
        })
      )

      // pricing.price_version lookup + transactional order persistence
      // (BEGIN / order_ext insert / COMMIT) + stripe_session_id backfill.
      mockAppQuery
        .mockResolvedValueOnce({ rows: [{ id: "pv-1" }] })
        .mockResolvedValue({ rows: [] })

      if (sku === "bundle_deep_opn") {
        mockGeoQuery.mockResolvedValueOnce({
          rows: [
            {
              parcel_eid: "100100000001720",
              dataset_version: "mnvp-2026",
              status: "eligible",
              reason_codes: [],
              primary_eup_code: "EUP-1",
              eup_codes: ["EUP-1"],
              coverage_share: 1,
              verbatim_articles: 3,
            },
          ],
        })
      }

      const req = new NextRequest("http://localhost:3000/api/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          sku,
          paymentMethod: "card",
          buyerEmail: "kupec@example.com",
          zvpot1WaiverAccepted: true,
          parcelEid: "100100000001720",
          koId: 1720,
          parcelNumber: "19/4",
          returnPath:
            "/analiza/1720/19-4?session_id=cs_test_stale&token=oldtok",
        }),
      })

      const res = await checkoutPost(req)
      expect(res.status).toBe(200)

      const formParams = new URLSearchParams(capturedBody)
      const successUrl = formParams.get("success_url") ?? ""
      const parsedSuccess = new URL(successUrl)
      // Verified return is handled by /API/checkout/return, which sets the
      // short-lived HttpOnly order-access cookie, then redirects to the parcel.
      expect(parsedSuccess.pathname).toBe("/api/checkout/return")
      expect(parsedSuccess.searchParams.get("checkout")).toBe("success")
      expect(parsedSuccess.searchParams.get("order")).toMatch(
        /^[0-9a-f-]{36}$/i
      )
      expect(parsedSuccess.searchParams.getAll("session_id")).toEqual([
        "{CHECKOUT_SESSION_ID}",
      ])
      const returnPath = parsedSuccess.searchParams.get("return_path") ?? ""
      const parsedReturn = new URL(returnPath, successUrl)
      expect(parsedReturn.pathname).toBe("/analiza/1720/19-4")
      expect(parsedReturn.searchParams.has("token")).toBe(false)
      expect(parsedSuccess.searchParams.has("token")).toBe(false)
    }
  })

  it("checkout/return rejects protocol-relative //evil.com return_path and falls back to /racun", async () => {
    delete process.env.NEXT_PUBLIC_APP_URL
    delete process.env.NEXT_PUBLIC_SITE_URL
    delete process.env.APP_PUBLIC_URL
    const req = new NextRequest(
      "http://localhost:3000/api/checkout/return?return_path=//evil.com"
    )
    const res = await checkoutReturnGet(req)
    expect(res.status).toBe(302)
    expect(res.headers.get("location")).toBe("http://localhost:3000/racun")
  })

  it("checkout/return uses forwarded public origin instead of 0.0.0.0:3000", async () => {
    delete process.env.NEXT_PUBLIC_APP_URL
    delete process.env.NEXT_PUBLIC_SITE_URL
    delete process.env.APP_PUBLIC_URL
    const req = new NextRequest("http://0.0.0.0:3000/api/checkout/return", {
      headers: {
        "x-forwarded-proto": "https",
        "x-forwarded-host": "geopodatki.si",
      },
    })
    const res = await checkoutReturnGet(req)
    expect(res.status).toBe(302)
    expect(res.headers.get("location")).toBe("https://geopodatki.si/racun")
  })
})
