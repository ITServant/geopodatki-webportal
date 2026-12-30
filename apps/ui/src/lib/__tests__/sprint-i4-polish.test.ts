import fs from "node:fs"
import path from "node:path"

import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mockGeoQuery = vi.fn()
const mockGetGeoPool = vi.fn()
const mockDbExecute = vi.fn()

vi.mock("@/lib/geo-db", () => ({
  getGeoPool: () => mockGetGeoPool(),
}))

vi.mock("@/lib/env-vars", () => ({
  getEnvVar: (key: string) => {
    if (key === "DATABASE_URL_APP") {
      return "postgres://test:test@localhost:5432/app"
    }
    if (key === "APP_PUBLIC_URL") {
      return "https://geopodatki.si"
    }
  },
}))

vi.mock("@/lib/general-helpers", () => ({
  isProduction: () => true,
}))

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

describe("Sprint I4: polish, cache/rate-limit, manifest, robots AI bots, llms.txt & CRM tagging", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.DATABASE_URL_APP = "postgres://test:test@localhost:5432/app"
  })

  it("sets public edge Cache-Control header on 200 precheck responses and rate limits excessive requests", async () => {
    mockGetGeoPool.mockReturnValue({ query: mockGeoQuery })
    mockGeoQuery
      .mockResolvedValueOnce({
        rows: [
          {
            eid: "P-1",
            ko_id: 1736,
            ko_name: "Bežigrad",
            parcel_number: "412/3",
            municipality: "Ljubljana",
            area_official_m2: 650,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })

    const { GET } = await import("@/app/api/legalizacija/precheck/route")
    const req = new NextRequest(
      "http://localhost:3000/api/legalizacija/precheck?koId=1736&parcelNumber=412-3&era=1995_2005",
      { headers: { "x-forwarded-for": "198.51.100.10" } }
    )
    const res = await GET(req)
    expect(res.status).toBe(200)
    expect(res.headers.get("cache-control")).toBe(
      "public, s-maxage=300, stale-while-revalidate=600"
    )

    // Exhaust the 30-request window for a single IP
    const floodIp = "198.51.100.99"
    let lastStatus = 200
    for (let i = 0; i < 31; i++) {
      const r = await GET(
        new NextRequest(
          "http://localhost:3000/api/legalizacija/precheck?koId=bad",
          { headers: { "x-forwarded-for": floodIp } }
        )
      )
      lastStatus = r.status
    }
    expect(lastStatus).toBe(429)
  })

  it("generates manifest-first PWA metadata matching light --gp-* palette and shortcuts", async () => {
    const { default: manifest } = await import("@/app/manifest")
    const m = manifest()
    expect(m.name).toBe("Geopodatki.si — Vpogled v zemljišče in legalizacija")
    expect(m.short_name).toBe("Geopodatki")
    expect(m.start_url).toBe("/sl")
    expect(m.display).toBe("standalone")
    expect(m.background_color).toBe("#FAFAF9")
    expect(m.theme_color).toBe("#C8431A")
    expect(m.shortcuts?.map((s) => s.url)).toEqual([
      "/sl",
      "/sl/legalizacija",
      "/sl/racun",
    ])
  })

  it("allows AI search bots on public routes while keeping private routes disallowed in robots.ts", async () => {
    const { default: robots } = await import("@/app/robots")
    const out = robots()
    const rules = Array.isArray(out.rules) ? out.rules : [out.rules]
    const aiRule = rules.find(
      (r) => Array.isArray(r.userAgent) && r.userAgent.includes("OAI-SearchBot")
    )
    expect(aiRule).toBeDefined()
    for (const bot of [
      "Googlebot",
      "OAI-SearchBot",
      "PerplexityBot",
      "Claude-SearchBot",
    ]) {
      expect(aiRule?.userAgent).toContain(bot)
    }
    expect(aiRule?.allow).toContain("/legalizacija")
    expect(aiRule?.allow).toContain("/kako-deluje")
    expect(aiRule?.disallow).toContain("/api/*")
    expect(aiRule?.disallow).toContain("/racun")
    expect(aiRule?.disallow).toContain("/analiza/*")
    expect(aiRule?.disallow).toContain("/moje/*")
  })

  it("serves crisp /llms.txt with GZ-1C 22. 12. 2026 status and eZK disclaimer", async () => {
    const { GET } = await import("@/app/llms.txt/route")
    const res = GET()
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(text).toContain("GZ-1C")
    expect(text).toContain("22. 12. 2026")
    expect(text).toContain("eZK")
    expect(text).toContain("lokacijska informacija")
    expect(text).toContain("/legalizacija")
    expect(text).toContain("/kako-deluje")
  })

  it("upserts GZ-1C Obvestila tag and links mod_crm.contact_tags for gz1c_decree_alert leads", async () => {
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

    const { POST } = await import("@/app/api/crm/leads/route")
    const req = new NextRequest("http://localhost:3000/api/crm/leads", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-forwarded-for": "198.51.100.22",
      },
      body: JSON.stringify({
        email: "gz1c@example.si",
        leadHook: "gz1c_decree_alert",
        consentAccepted: true,
        koId: 1723,
        parcelNumber: "699",
      }),
    })
    const res = await POST(req)
    expect(res.status).toBe(201)

    const executedSql = mockDbExecute.mock.calls
      .map((call) =>
        (call[0] as { strings?: readonly string[] })?.strings?.join(" ")
      )
      .join("\n")
    expect(executedSql).toContain("mod_crm.tags")
    expect(executedSql).toContain("GZ-1C Obvestila")
    expect(executedSql).toContain("mod_crm.contact_tags")
  })

  it("opens sample preview links in a new tab and includes JSON-LD on /kako-deluje", () => {
    const wizardSrc = fs.readFileSync(
      path.join(
        UI_ROOT,
        "src/app/[locale]/(marcom)/legalizacija/_components/LegalizacijaWizard.tsx"
      ),
      "utf8"
    )
    const trustSrc = fs.readFileSync(
      path.join(UI_ROOT, "src/components/ReportTrustBox.tsx"),
      "utf8"
    )
    const kakoDelujeSrc = fs.readFileSync(
      path.join(UI_ROOT, "src/app/[locale]/(marcom)/kako-deluje/page.tsx"),
      "utf8"
    )

    expect(wizardSrc).toContain('target="_blank"')
    expect(wizardSrc).toContain('rel="noopener noreferrer"')
    expect(trustSrc).toContain('target="_blank"')
    expect(trustSrc).toContain('rel="noopener noreferrer"')
    expect(kakoDelujeSrc).toContain("BreadcrumbList")
    expect(kakoDelujeSrc).toContain("SoftwareApplication")
    expect(kakoDelujeSrc).toContain("safeJsonLd(")
  })
})
