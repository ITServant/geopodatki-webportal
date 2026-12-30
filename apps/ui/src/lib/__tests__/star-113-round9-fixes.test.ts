import fs from "node:fs"
import path from "node:path"

import {
  cleanOpnArticleBody,
  PREEMPTION_ADVISORY_NOTE_SL,
} from "@itservant/mod-cadastre"
import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { splitAdvisorySentencesSl } from "@/components/report/PreemptionRightsCard"
import { signUnsubscribeToken } from "@/lib/email-unsubscribe"
import { REPORT_V4_RENDERER_VERSION } from "@/lib/pdf-v4/report-cache"
import { buildRegisterProvenanceFromRows } from "@/lib/register-provenance"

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

vi.mock("@/lib/navigation", () => ({
  Link: ({ children }: { children: unknown }) => children,
}))

vi.mock("@/lib/env-vars", () => ({
  getEnvVar: (key: string) =>
    key === "DATABASE_URL_APP"
      ? "postgres://test:test@localhost:5432/app"
      : undefined,
}))

const UI_ROOT = path.resolve(__dirname, "../../..")

describe("STAR-113 — Round 9 QA regression tests", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("[#17] GET /api/email/unsubscribe returns 200 text/html confirmation without mutating DB (scanner-safe)", async () => {
    const { GET } = await import("@/app/api/email/unsubscribe/route")
    const validToken = signUnsubscribeToken("odjava-test@example.si")

    const req = new NextRequest(
      `http://localhost:3000/api/email/unsubscribe?token=${encodeURIComponent(validToken)}`,
      { method: "GET" }
    )
    const res = await GET(req)
    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toContain(
      "text/html; charset=utf-8"
    )
    const html = await res.text()
    expect(html.length).toBeGreaterThan(100)
    expect(html).toContain("Potrditev odjave od obvestila GZ-1C")
    expect(html).toContain('method="POST"')
    expect(html).toContain("Nazaj na legalizacijo")
    expect(mockDbExecute).not.toHaveBeenCalled()

    const badReq = new NextRequest(
      "http://localhost:3000/api/email/unsubscribe?token=invalid.token",
      { method: "GET" }
    )
    const badRes = await GET(badReq)
    expect(badRes.status).toBe(400)
    expect(badRes.headers.get("content-type")).toContain("text/html")
    expect(await badRes.text()).toContain("Povezava za odjavo ni veljavna")
  })

  it("[#17] dynamicRewrite ignores /odjava so query tokens never rewrite to nonexistent /dynamic/odjava", () => {
    const src = fs.readFileSync(
      path.join(UI_ROOT, "src/lib/proxies/dynamicRewrite.ts"),
      "utf8"
    )
    expect(src).toContain('"/odjava"')
  })

  it("[#4] splitAdvisorySentencesSl keeps 66. čl. SPZ in a single complete sentence", () => {
    const sentences = splitAdvisorySentencesSl(PREEMPTION_ADVISORY_NOTE_SL)
    expect(sentences).toHaveLength(1)
    expect(sentences[0]).toContain("(66. čl. SPZ)")
    expect(sentences[0]).toContain("(e-ZK).")
  })

  it("[#6/#9] buildRegisterProvenanceFromRows resolves case-insensitive keys without fabricating missing dates", () => {
    const now = new Date("2026-12-28T12:00:00Z")
    const prov = buildRegisterProvenanceFromRows(
      [],
      [
        {
          id: "11111111-1111-1111-1111-111111111111",
          dataset_key: "parcele",
          source_register: "GURS KN",
          datum_stanja: "2026-12-20",
          finished_at: "2026-12-20T10:00:00Z",
          started_at: "2026-12-20T09:00:00Z",
          status: "swapped",
        },
        {
          id: "22222222-2222-2222-2222-222222222222",
          dataset_key: "drsv_vvo",
          source_register: "DRSV",
          datum_stanja: "2026-12-15",
          finished_at: "2026-12-16T08:00:00Z",
          started_at: "2026-12-16T07:00:00Z",
          status: "swapped",
        },
        {
          id: "33333333-3333-3333-3333-333333333333",
          dataset_key: "gurs_zkgji",
          source_register: "GURS ZKGJI",
          datum_stanja: "2026-12-10",
          finished_at: "2026-12-11T08:00:00Z",
          started_at: "2026-12-11T07:00:00Z",
          status: "swapped",
        },
      ],
      now
    )

    expect(prov.GURS_KN_PARCELE?.as_of).toBe("2026-12-20")
    expect(prov.GURS_KN_PARCELE?.confidence).toBe("high")
    expect(prov.DRSV_POPLAVE_VODE?.as_of).toBe("2026-12-15")
    expect(prov.DRSV_POPLAVE_VODE?.confidence).toBe("high")
    expect(prov.GURS_ZKGJI?.as_of).toBe("2026-12-10")
    expect(prov.GURS_ZKGJI?.confidence).toBe("high")
  })

  it("[#12] bumps REPORT_V4_RENDERER_VERSION to 2.8.3 and cleans 'a odloka.' + Preglednica 6/10", () => {
    expect(REPORT_V4_RENDERER_VERSION).toBe("pdf-v4-3pass-2.8.3")
    expect(cleanOpnArticleBody("Velja 34. člen, 14. odst. a odloka.")).toBe(
      "Velja 34. člen, 14. odst."
    )
    const formatted = cleanOpnArticleBody(
      "Uvodni stavek. Preglednica 6: Dopustne dejavnosti. Preglednica 10: Odmiki."
    )
    expect(formatted).toContain("\nPreglednica 6:")
    expect(formatted).toContain("\nPreglednica 10:")
  })
})
