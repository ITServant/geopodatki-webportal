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
    },
  }),
}))

vi.mock("@/lib/geo-db", () => ({
  getGeoPool: () => (mockGeoAvailable ? { query: mockGeoQuery } : null),
}))

import { POST as checkoutPost } from "@/app/api/checkout/route"
import { POST as webhookPost } from "@/app/api/checkout/webhook/route"
import { decodeBase64Bytes, sanitizePdfV4Text } from "@/lib/pdf-v4/typography"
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
    for (let p = 1; p <= built.pageCount; p++) {
      expect(built.extractedText).toContain(
        `Stran ${String(p)} od ${String(built.pageCount)}`
      )
    }
  })
})
