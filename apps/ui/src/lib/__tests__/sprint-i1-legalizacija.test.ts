import fs from "node:fs"
import path from "node:path"

import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { GZ1C_LEGISLATIVE_STATUS_NOTICE_SL } from "@/lib/gz1c-notice"
import { LEGALIZACIJA_FAQ_ITEMS } from "@/lib/legalizacija-faq"

const mockGeoQuery = vi.fn()
const mockGetGeoPool = vi.fn()

vi.mock("@/lib/geo-db", () => ({
  getGeoPool: () => mockGetGeoPool(),
}))

vi.mock("@/lib/env-vars", () => ({
  getEnvVar: (key: string) =>
    key === "DATABASE_URL_APP"
      ? "postgres://test:test@localhost:5432/app"
      : undefined,
}))

const mockDbExecute = vi.fn()
vi.mock("@repo/db", () => ({
  getAppDb: () => ({
    transaction: async (
      fn: (tx: { execute: typeof mockDbExecute }) => Promise<unknown>
    ) => fn({ execute: mockDbExecute }),
  }),
  sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({
    strings,
    values,
  }),
}))

const UI_ROOT = path.resolve(__dirname, "../../..")

describe("Sprint I1: /legalizacija pre-check API, GZ-1C alert, FAQ/JSON-LD parity & sitemap", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.DATABASE_URL_APP = "postgres://test:test@localhost:5432/app"
  })

  it("validates query params on GET /api/legalizacija/precheck (400)", async () => {
    const { GET } = await import("@/app/api/legalizacija/precheck/route")
    const req = new NextRequest(
      "http://localhost:3000/api/legalizacija/precheck?koId=abc&parcelNumber="
    )
    const res = await GET(req)
    expect(res.status).toBe(400)
  })

  it("returns 503 when geo DB pool is unavailable", async () => {
    mockGetGeoPool.mockReturnValue(null)
    const { GET } = await import("@/app/api/legalizacija/precheck/route")
    const req = new NextRequest(
      "http://localhost:3000/api/legalizacija/precheck?koId=1736&parcelNumber=412-3"
    )
    const res = await GET(req)
    expect(res.status).toBe(503)
  })

  it("returns 404 when parcel does not exist", async () => {
    mockGetGeoPool.mockReturnValue({ query: mockGeoQuery })
    mockGeoQuery.mockResolvedValueOnce({ rows: [] })

    const { GET } = await import("@/app/api/legalizacija/precheck/route")
    const req = new NextRequest(
      "http://localhost:3000/api/legalizacija/precheck?koId=1736&parcelNumber=99999"
    )
    const res = await GET(req)
    expect(res.status).toBe(404)
  })

  it("returns free triage payload without leaking paid OPN or ETN data", async () => {
    mockGetGeoPool.mockReturnValue({ query: mockGeoQuery })
    mockGeoQuery
      .mockResolvedValueOnce({
        rows: [
          {
            eid: "PARCEL-EID-1",
            ko_id: 1736,
            ko_name: "Bežigrad",
            parcel_number: "412/3",
            municipality: "Ljubljana",
            area_official_m2: 650,
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            stavba_eid: "STAVBA-1",
            building_number: "123",
            year_built: 1998,
            floors: 2,
            footprint_area_m2: 110,
            parts_count: 1,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] })

    const { GET } = await import("@/app/api/legalizacija/precheck/route")
    const req = new NextRequest(
      "http://localhost:3000/api/legalizacija/precheck?koId=1736&parcelNumber=412-3&era=1995_2005&finished=true&inspectionActive=false"
    )
    const res = await GET(req)
    expect(res.status).toBe(200)
    const body = (await res.json()) as Record<string, unknown>
    expect(body).toHaveProperty("cadastreStatus")
    expect(body).toHaveProperty("mnenjedajalci")
    expect(body).toHaveProperty("activeTrack")
    expect(body).toHaveProperty("gz1cInformationalNoteSl")
    expect(body).not.toHaveProperty("opnRules")
    expect(body).not.toHaveProperty("etnTransactions")
  })

  it("allows optional name for gz1c_decree_alert while enforcing consentAccepted: true", async () => {
    const { POST } = await import("@/app/api/crm/leads/route")

    const noConsentReq = new NextRequest(
      "http://localhost:3000/api/crm/leads",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-forwarded-for": "test-client-a",
        },
        body: JSON.stringify({
          email: "alert@example.si",
          leadHook: "gz1c_decree_alert",
          consentAccepted: false,
        }),
      }
    )
    expect((await POST(noConsentReq)).status).toBe(400)

    const missingNameOtherHookReq = new NextRequest(
      "http://localhost:3000/api/crm/leads",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-forwarded-for": "test-client-b",
        },
        body: JSON.stringify({
          email: "other@example.si",
          leadHook: "other_hook",
          consentAccepted: true,
        }),
      }
    )
    expect((await POST(missingNameOtherHookReq)).status).toBe(400)

    mockDbExecute
      .mockResolvedValueOnce({ rows: [] }) // set_config
      .mockResolvedValueOnce({ rows: [] }) // existingIdentity
      .mockResolvedValueOnce({
        rows: [{ id: "11111111-1111-1111-1111-111111111111" }],
      }) // insert contact
      .mockResolvedValueOnce({ rows: [] }) // insert identity
      .mockResolvedValueOnce({
        rows: [{ id: "99999999-9999-9999-9999-999999999999" }],
      }) // upsert tag
      .mockResolvedValueOnce({ rows: [] }) // insert contact_tags
      .mockResolvedValueOnce({
        rows: [{ id: "22222222-2222-2222-2222-222222222222" }],
      }) // insert activity

    const validAlertReq = new NextRequest(
      "http://localhost:3000/api/crm/leads",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-forwarded-for": "test-client-c",
        },
        body: JSON.stringify({
          email: "alert@example.si",
          leadHook: "gz1c_decree_alert",
          consentAccepted: true,
        }),
      }
    )
    const okRes = await POST(validAlertReq)
    expect(okRes.status).toBe(201)
  })

  it("keeps /legalizacija visible FAQ and FAQPage JSON-LD derived from the exact same source and registered in sitemap.ts", () => {
    const pageSource = fs.readFileSync(
      path.join(UI_ROOT, "src/app/[locale]/(marcom)/legalizacija/page.tsx"),
      "utf8"
    )
    expect(pageSource).toContain("LEGALIZACIJA_FAQ_ITEMS.map((item) => ({")
    expect(pageSource).toContain("LEGALIZACIJA_FAQ_ITEMS.map((item) => (")
    expect(pageSource).toContain("/vodnik/preverjanje-pred-legalizacijo-gz-1c")
    expect(pageSource).toContain("/vodnik/legalizacija-gz-1c")

    expect(
      LEGALIZACIJA_FAQ_ITEMS.some(
        (item) => item.answer === GZ1C_LEGISLATIVE_STATUS_NOTICE_SL
      )
    ).toBe(true)

    const sitemapSource = fs.readFileSync(
      path.join(UI_ROOT, "src/app/sitemap.ts"),
      "utf8"
    )
    expect(sitemapSource).toContain('"/legalizacija"')
    expect(sitemapSource).toMatch(
      /legalizacijaUrl\.href[\s\S]{0,80}priority:\s*0\.9/
    )
  })
})
