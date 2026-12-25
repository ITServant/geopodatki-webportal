import fs from "node:fs"
import path from "node:path"

import {
  buildLegalizationPrecheck,
  resolveRegimesAndMnenjedajalci,
} from "@itservant/mod-cadastre"
import { renderEmailTemplate } from "@itservant/mod-ops"
import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  signUnsubscribeToken,
  UNSUBSCRIBE_SCOPE_GZ1C,
  verifyUnsubscribeToken,
} from "@/lib/email-unsubscribe"
import { GZ1C_LEGISLATIVE_STATUS_BULLETS_SL } from "@/lib/gz1c-notice"
import { LEGALIZACIJA_FAQ_ITEMS } from "@/lib/legalizacija-faq"

const mockDbExecute = vi.fn()
vi.mock("@repo/db", () => ({
  getAppDb: () => ({
    execute: (...args: unknown[]) => mockDbExecute(...args),
    transaction: async (
      fn: (tx: { execute: typeof mockDbExecute }) => Promise<unknown>
    ) => fn({ execute: mockDbExecute }),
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

const UI_ROOT = path.resolve(__dirname, "../../..")

describe("Sprint I7 — Round 8 Review Fixes (#1–#5)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.DATABASE_URL_APP = "postgres://test:test@localhost:5432/app"
  })

  it("signs and verifies HMAC-SHA256 unsubscribe tokens and rejects tampered tokens", () => {
    const token = signUnsubscribeToken("Lastnik@Example.si", {
      iat: Math.floor(Date.now() / 1000) - 60,
    })
    const payload = verifyUnsubscribeToken(token)
    expect(payload).not.toBeNull()
    expect(payload?.email).toBe("lastnik@example.si")
    expect(payload?.scope).toBe(UNSUBSCRIBE_SCOPE_GZ1C)

    // Tampered signature
    const [enc, sig] = token.split(".")
    const tamperedSig = `${enc}.${sig?.slice(0, -1)}${sig?.endsWith("a") ? "b" : "a"}`
    expect(verifyUnsubscribeToken(tamperedSig)).toBeNull()

    // Tampered payload
    const attackerJson = JSON.stringify({
      email: "attacker@example.si",
      scope: UNSUBSCRIBE_SCOPE_GZ1C,
      iat: Math.floor(Date.now() / 1000),
    })
    // eslint-disable-next-line unicorn/prefer-uint8array-base64 -- Node < 24 lib target
    const fakePayload = Buffer.from(attackerJson, "utf8").toString("base64url")
    expect(verifyUnsubscribeToken(`${fakePayload}.${sig}`)).toBeNull()

    // Missing / malformed
    expect(verifyUnsubscribeToken("")).toBeNull()
    expect(verifyUnsubscribeToken("not-a-token")).toBeNull()
  })

  it("renders concise Slovenian GZ-1C confirmation email with unsubscribe & privacy links", () => {
    const rendered = renderEmailTemplate({
      template: "gz1c_decree_alert_confirmation",
      consentAuditId: "gz1c:test-audit-123",
      consentDateSl: "25. 12. 2026 14:20",
      parcelRef: "k.o. 1720 / 19/4",
      privacyUrl: "https://geopodatki.si/sl/zasebnost",
      unsubscribeUrl: "https://geopodatki.si/sl/odjava?token=abc",
    })

    expect(rendered.subject).toContain("GZ-1C")
    expect(rendered.text).toContain("k.o. 1720 / 19/4")
    expect(rendered.text).toContain("ni redno marketinško obvestilo")
    expect(rendered.text).toContain("ECO-VIVO d.o.o.")
    expect(rendered.text).toContain("gz1c:test-audit-123")
    expect(rendered.text).toContain("/sl/zasebnost")
    expect(rendered.text).toContain("/sl/odjava?token=abc")
    expect(rendered.html).toContain("Odjava z enim klikom")
    expect(rendered.text.toLowerCase()).not.toContain("dosje")
  })

  it("handles POST /api/email/unsubscribe for RFC 8058 one-click & rejects invalid tokens", async () => {
    const { POST } = await import("@/app/api/email/unsubscribe/route")

    const badReq = new NextRequest(
      "http://localhost:3000/api/email/unsubscribe?token=invalid.sig",
      { method: "POST" }
    )
    expect((await POST(badReq)).status).toBe(400)

    mockDbExecute.mockResolvedValueOnce({ rows: [] })
    const validToken = signUnsubscribeToken("odjava@example.si")
    const okReq = new NextRequest(
      `http://localhost:3000/api/email/unsubscribe?token=${encodeURIComponent(validToken)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "List-Unsubscribe=One-Click",
      }
    )
    const okRes = await POST(okReq)
    expect(okRes.status).toBe(200)
    const json = (await okRes.json()) as { ok: boolean; message: string }
    expect(json.ok).toBe(true)
    expect(json.message).toContain("Odjava je uspela")
  })

  it("enqueues GZ-1C confirmation email once and applies 24h dedup guard", async () => {
    const { POST } = await import("@/app/api/crm/leads/route")

    // First request: not queued in last 24h -> queues email (201)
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
      .mockResolvedValueOnce({ rows: [] }) // clearEmailSuppressionForReason
      .mockResolvedValueOnce({ rows: [] }) // 24h recent check
      .mockResolvedValueOnce({ rows: [] }) // isEmailSuppressed
      .mockResolvedValueOnce({ rows: [] }) // insert core.job_queue

    const req1 = new NextRequest("http://localhost:3000/api/crm/leads", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-forwarded-for": "i7-test-1",
      },
      body: JSON.stringify({
        email: "gz1c-new@example.si",
        leadHook: "gz1c_decree_alert",
        koId: 1720,
        parcelNumber: "19/4",
        consentAccepted: true,
      }),
    })
    const res1 = await POST(req1)
    expect(res1.status).toBe(201)
    const body1 = (await res1.json()) as {
      ok: boolean
      confirmationQueued: boolean
      confirmationDeduped24h: boolean
    }
    expect(body1.ok).toBe(true)
    expect(body1.confirmationQueued).toBe(true)
    expect(body1.confirmationDeduped24h).toBe(false)

    // Second request within 24h -> deduped, returns calm 200 without re-queueing
    mockDbExecute.mockReset()
    mockDbExecute
      .mockResolvedValueOnce({ rows: [] }) // set_config
      .mockResolvedValueOnce({
        rows: [{ contact_id: "11111111-1111-1111-1111-111111111111" }],
      }) // existingIdentity
      .mockResolvedValueOnce({ rows: [] }) // update contact
      .mockResolvedValueOnce({
        rows: [{ id: "99999999-9999-9999-9999-999999999999" }],
      }) // upsert tag
      .mockResolvedValueOnce({ rows: [] }) // insert contact_tags
      .mockResolvedValueOnce({ rows: [] }) // insert activity (conflict nothing)
      .mockResolvedValueOnce({ rows: [] }) // clearEmailSuppressionForReason
      .mockResolvedValueOnce({ rows: [{ exists: 1 }] }) // 24h recent check -> hit!

    const req2 = new NextRequest("http://localhost:3000/api/crm/leads", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-forwarded-for": "i7-test-2",
      },
      body: JSON.stringify({
        email: "gz1c-new@example.si",
        leadHook: "gz1c_decree_alert",
        consentAccepted: true,
      }),
    })
    const res2 = await POST(req2)
    expect(res2.status).toBe(200)
    const body2 = (await res2.json()) as {
      ok: boolean
      confirmationQueued: boolean
      confirmationDeduped24h: boolean
    }
    expect(body2.ok).toBe(true)
    expect(body2.confirmationQueued).toBe(false)
    expect(body2.confirmationDeduped24h).toBe(true)
  })

  it("ensures /sl/odjava has robots noindex/nofollow and required Slovenian copy", () => {
    const odjavaSource = fs.readFileSync(
      path.join(UI_ROOT, "src/app/[locale]/(marcom)/odjava/page.tsx"),
      "utf8"
    )
    expect(odjavaSource).toContain("index: false")
    expect(odjavaSource).toContain("follow: false")
    expect(odjavaSource).toContain("MarcomHeader")
    expect(odjavaSource).toContain("MarcomFooter")
    expect(odjavaSource).toContain(
      "Odjava je uspela. Vaš e-poštni naslov je odstranjen s seznama"
    )
  })

  it("filters empty/whitespace protection regime items so no orphan bullet renders", () => {
    const unified = resolveRegimesAndMnenjedajalci([
      {
        id: "empty-1",
        source: "ZVKD",
        kind: "heritage",
        tier: "vplivno_obmocje",
        esdId: " ".repeat(3),
        nameSl: " ".repeat(3),
        legalRef: null,
        severity: "caution",
        asOf: "2026-12-01",
      },
      {
        id: "valid-1",
        source: "ZVKD",
        kind: "heritage",
        tier: "spomenik",
        esdId: "391",
        nameSl: "Ljubljana - Mestno jedro",
        legalRef: null,
        severity: "blocking",
        asOf: "2026-12-01",
      },
    ])
    expect(unified.mnenjedajalci).toHaveLength(1)
    expect(unified.mnenjedajalci[0]?.reasonSl).toBe(
      "Ljubljana - Mestno jedro (EŠD 391)"
    )

    const precheck = buildLegalizationPrecheck({
      koId: 1720,
      koName: "KRAKOVSKO PREDMESTJE",
      parcelNumber: "19/4",
      municipality: "Ljubljana",
      areaOfficialM2: 320,
      buildings: [],
      protectionRegimes: [
        {
          id: "empty-1",
          source: "DRSV",
          kind: "flood",
          tier: null,
          esdId: null,
          nameSl: " ",
          legalRef: null,
          severity: "info",
          asOf: "2026-12-01",
        },
        {
          id: "valid-1",
          source: "ZVKD",
          kind: "heritage",
          tier: "spomenik",
          esdId: "391",
          nameSl: "Ljubljana - Mestno jedro",
          legalRef: null,
          severity: "blocking",
          asOf: "2026-12-01",
        },
      ],
    })
    expect(precheck.mnenjedajalci).toHaveLength(1)
    expect(precheck.mnenjedajalci[0]?.authorityCode).toBe("ZVKD")

    const wizardSource = fs.readFileSync(
      path.join(
        UI_ROOT,
        "src/app/[locale]/(marcom)/legalizacija/_components/LegalizacijaWizard.tsx"
      ),
      "utf8"
    )
    expect(wizardSource).toContain("visibleMnenjedajalci")
    expect(wizardSource).toContain("list-none")
  })

  it("uses 19,90 € formatting and includes the 2 new practical homeowner FAQs", () => {
    const faqSource = fs.readFileSync(
      path.join(UI_ROOT, "src/lib/legalizacija-faq.ts"),
      "utf8"
    )
    const wizardSource = fs.readFileSync(
      path.join(
        UI_ROOT,
        "src/app/[locale]/(marcom)/legalizacija/_components/LegalizacijaWizard.tsx"
      ),
      "utf8"
    )
    expect(faqSource).not.toMatch(/€\d/)
    expect(wizardSource).not.toMatch(/€\d/)
    expect(faqSource).toContain("19,90 €")
    expect(wizardSource).toContain("19,90 €")

    expect(LEGALIZACIJA_FAQ_ITEMS.length).toBeGreaterThanOrEqual(6)
    expect(
      LEGALIZACIJA_FAQ_ITEMS.some((item) =>
        item.question.toLowerCase().includes("geodeta ali projektanta")
      )
    ).toBe(true)
    expect(
      LEGALIZACIJA_FAQ_ITEMS.some((item) =>
        item.question.toLowerCase().includes("kataster stavb")
      )
    ).toBe(true)
  })

  it("unifies terracotta --gp-accent on Kataster in stavbe layer in InteractiveParcelXray", () => {
    const xraySource = fs.readFileSync(
      path.join(
        UI_ROOT,
        "src/app/[locale]/(marcom)/kako-deluje/_components/InteractiveParcelXray.tsx"
      ),
      "utf8"
    )
    expect(xraySource).not.toContain("--gp-status-ok")
    expect(xraySource).toContain('preserveAspectRatio="xMidYMid meet"')
    expect(xraySource).toContain("min-h-[44px]")
    expect(xraySource).toContain('reducedMotion="user"')
    expect(xraySource.toLowerCase()).not.toContain("dosje")
  })

  it("breaks /povzetek legislative notice into scannable bullets preserving exact dates", () => {
    const joined = GZ1C_LEGISLATIVE_STATUS_BULLETS_SL.map(
      (b) => `${b.label} ${b.text}`
    ).join(" ")
    expect(joined).toContain("22. 12. 2026")
    expect(joined).toContain("31. 12. 2030")
    expect(GZ1C_LEGISLATIVE_STATUS_BULLETS_SL.length).toBeGreaterThanOrEqual(3)

    const povzetekSource = fs.readFileSync(
      path.join(
        UI_ROOT,
        "src/app/[locale]/(marcom)/povzetek/[ko]/[st]/page.tsx"
      ),
      "utf8"
    )
    expect(povzetekSource).toContain("GZ1C_LEGISLATIVE_STATUS_BULLETS_SL")
    expect(povzetekSource).toContain("Stanje zakonodaje (22. 12. 2026)")
  })
})
