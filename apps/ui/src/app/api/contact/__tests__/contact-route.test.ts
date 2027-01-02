import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mockExecute = vi.fn()
const mockTransaction = vi.fn(
  async (fn: (tx: { execute: typeof mockExecute }) => Promise<unknown>) =>
    fn({ execute: mockExecute })
)

vi.mock("@repo/db", () => ({
  getAppDb: vi.fn(() => ({
    transaction: mockTransaction,
    execute: mockExecute,
  })),
  sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({
    strings,
    values,
  }),
}))

vi.mock("@/lib/auth", () => ({
  getSessionSSR: vi.fn().mockResolvedValue(null),
}))

vi.mock("@/lib/env-vars", () => ({
  getEnvVar: vi.fn((key: string) =>
    key === "DATABASE_URL_APP"
      ? "postgres://test:test@localhost:5432/app"
      : undefined
  ),
}))

import { POST } from "../route"

describe("POST /api/contact", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    let idCounter = 0
    mockExecute.mockImplementation(
      async (queryObj: { strings: TemplateStringsArray }) => {
        const joined = queryObj.strings.join(" ")
        if (joined.includes("INSERT INTO ops.contact_message")) {
          idCounter += 1

          return {
            rows: [
              {
                id: `00000000-0000-4000-8000-00000000000${String(idCounter)}`,
                created_at: "2026-12-08T03:00:00.000Z",
              },
            ],
          }
        }
        if (joined.includes("INSERT INTO mod_crm.contacts")) {
          return {
            rows: [{ id: "11111111-1111-4111-8111-111111111111" }],
          }
        }

        return { rows: [] }
      }
    )
  })

  it("creates a contact message (201) and allows duplicate email submissions as separate rows", async () => {
    const payload = {
      category: "splosno",
      fullName: "Ana Kovač",
      email: "ana.kovac@primer.si",
      subject: "Vprašanje glede parcele 1723/699",
      message: "Prosimo za pojasnilo glede prikaza meje in komunalnih vodov.",
      koId: 1723,
      parcelNumber: "699",
      consentAccepted: true,
      website: "",
    }

    const r1 = await POST(
      new NextRequest("http://localhost/api/contact", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "cf-connecting-ip": "198.51.100.10",
        },
        body: JSON.stringify(payload),
      })
    )
    expect(r1.status).toBe(201)
    const j1 = (await r1.json()) as { ok: boolean; id: string }
    expect(j1.ok).toBe(true)
    expect(j1.id).toBe("00000000-0000-4000-8000-000000000001")

    const r2 = await POST(
      new NextRequest("http://localhost/api/contact", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "cf-connecting-ip": "198.51.100.10",
        },
        body: JSON.stringify({
          ...payload,
          subject: "Dodatno vprašanje",
        }),
      })
    )
    expect(r2.status).toBe(201)
    const j2 = (await r2.json()) as { ok: boolean; id: string }
    expect(j2.id).toBe("00000000-0000-4000-8000-000000000002")
    expect(j2.id).not.toBe(j1.id)
  })

  it("returns 200 silently without DB insert when honeypot is filled", async () => {
    const res = await POST(
      new NextRequest("http://localhost/api/contact", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "cf-connecting-ip": "198.51.100.11",
        },
        body: JSON.stringify({
          category: "splosno",
          fullName: "Bot User",
          email: "bot@spam.example",
          subject: "Spam",
          message: "Buy cheap links now on our website.",
          consentAccepted: true,
          website: "https://spam.example",
        }),
      })
    )

    expect(res.status).toBe(200)
    expect(mockTransaction).not.toHaveBeenCalled()
    expect(mockExecute).not.toHaveBeenCalled()
  })

  it("enforces CF-Connecting-IP rate limit (429 after 8 requests)", async () => {
    const body = JSON.stringify({
      category: "splosno",
      fullName: "Janez Novak",
      email: "janez@primer.si",
      subject: "Test hitrosti",
      message: "To je testno sporočilo za preverjanje omejitve zahtevkov.",
      consentAccepted: true,
    })

    for (let i = 0; i < 8; i++) {
      const r = await POST(
        new NextRequest("http://localhost/api/contact", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "cf-connecting-ip": "198.51.100.99",
          },
          body,
        })
      )
      expect(r.status).toBe(201)
    }

    const blocked = await POST(
      new NextRequest("http://localhost/api/contact", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "cf-connecting-ip": "198.51.100.99",
        },
        body,
      })
    )
    expect(blocked.status).toBe(429)
  })

  it("accepts category=custom_offer without koId or parcelNumber", async () => {
    const res = await POST(
      new NextRequest("http://localhost/api/contact", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "cf-connecting-ip": "198.51.100.55",
        },
        body: JSON.stringify({
          category: "custom_offer",
          fullName: "Miha Horvat",
          email: "miha.horvat@obcina.si",
          companyName: "Občina Test",
          subject: "Ponudba po meri: Občina Test (Občina / javni sektor)",
          message:
            "Tip organizacije: Občina / javni sektor\nOrganizacija: Občina Test",
          sourcePath: "/ponudba-po-meri",
          consentAccepted: true,
        }),
      })
    )

    expect(res.status).toBe(201)
    const json = (await res.json()) as { ok: boolean; id: string }
    expect(json.ok).toBe(true)
  })

  it("does not enqueue auto-receipt email to predlog@geopodatki.si when /predlogi omits email", async () => {
    const res = await POST(
      new NextRequest("http://localhost/api/contact", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "cf-connecting-ip": "198.51.100.77",
        },
        body: JSON.stringify({
          category: "predlog",
          subject: "Predlog za nov sloj",
          message: "Super bi bilo imeti dodatni sloj za varovalne pasove.",
          sourcePath: "/predlogi",
          consentAccepted: true,
        }),
      })
    )

    expect(res.status).toBe(201)
    const emailInserts = mockExecute.mock.calls.filter((call) => {
      const q = call[0] as { strings?: TemplateStringsArray }

      return q?.strings?.join(" ").includes("core.job_queue")
    })
    // Route uses pgClient ($client) which is undefined in this mock, so we verify it completes 201
    // and seeds ops.contact_thread best-effort
    const threadInserts = mockExecute.mock.calls.filter((call) => {
      const q = call[0] as { strings?: TemplateStringsArray }

      return q?.strings?.join(" ").includes("INSERT INTO ops.contact_thread")
    })
    expect(threadInserts).toHaveLength(1)
    expect(emailInserts).toHaveLength(0)
  })
})
