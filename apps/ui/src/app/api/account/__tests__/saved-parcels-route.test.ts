import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mockGetSessionSSR = vi.fn()
const mockExecute = vi.fn()
const mockTransaction = vi.fn(
  async (fn: (tx: { execute: typeof mockExecute }) => Promise<unknown>) =>
    fn({ execute: mockExecute })
)

vi.mock("@/lib/auth", () => ({
  getSessionSSR: (...args: unknown[]) => mockGetSessionSSR(...args),
}))

vi.mock("@/lib/env-vars", () => ({
  getEnvVar: vi.fn((key: string) =>
    key === "DATABASE_URL_APP"
      ? "postgres://test:test@localhost:5432/app"
      : undefined
  ),
}))

vi.mock("@repo/db", () => ({
  getAppDb: vi.fn(() => ({
    execute: mockExecute,
    transaction: mockTransaction,
  })),
  sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({
    strings,
    values,
  }),
}))

import { DELETE, GET, POST } from "../saved-parcels/route"

describe("/api/account/saved-parcels", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("returns 401 when unauthenticated for GET, POST, and DELETE", async () => {
    mockGetSessionSSR.mockResolvedValue(null)

    const g = await GET(
      new NextRequest("http://localhost/api/account/saved-parcels")
    )
    expect(g.status).toBe(401)

    const p = await POST(
      new NextRequest("http://localhost/api/account/saved-parcels", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          parcelEid: "100100000277540800",
          koId: 1723,
          parcelNumber: "699",
        }),
      })
    )
    expect(p.status).toBe(401)

    const d = await DELETE(
      new NextRequest("http://localhost/api/account/saved-parcels", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ koId: 1723, parcelNumber: "699" }),
      })
    )
    expect(d.status).toBe(401)
  })

  it("supports GET list, POST batch sync, and DELETE for authenticated users", async () => {
    mockGetSessionSSR.mockResolvedValue({ user: { id: "user-123" } })
    mockExecute.mockResolvedValue({
      rows: [
        {
          id: "sp-1",
          parcel_eid: "100100000277540800",
          ko_id: 1723,
          ko_name: "Vič",
          parcel_number: "699",
          municipality: "Ljubljana",
          area_m2: "494.00",
          label: null,
          notes: null,
          merged_group_id: null,
          watch_alerts: false,
          created_at: "2026-12-08T03:00:00Z",
          updated_at: "2026-12-08T03:00:00Z",
        },
      ],
    })

    const g = await GET(
      new NextRequest("http://localhost/api/account/saved-parcels")
    )
    expect(g.status).toBe(200)
    const gJson = (await g.json()) as {
      items: { koId: number; parcelNumber: string }[]
    }
    expect(gJson.items).toHaveLength(1)
    expect(gJson.items[0]?.koId).toBe(1723)

    const p = await POST(
      new NextRequest("http://localhost/api/account/saved-parcels", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          items: [
            {
              parcelEid: "100100000277540800",
              koId: 1723,
              koName: "Vič",
              parcelNumber: "699",
              municipality: "Ljubljana",
              areaM2: 494,
            },
            {
              parcelEid: "100100000323504255",
              koId: 2606,
              koName: "Semedela",
              parcelNumber: "100/7",
              municipality: "Koper",
              areaM2: 483,
            },
          ],
        }),
      })
    )
    expect(p.status).toBe(200)
    const pJson = (await p.json()) as { ok: boolean; count: number }
    expect(pJson.ok).toBe(true)
    expect(pJson.count).toBe(2)

    const d = await DELETE(
      new NextRequest("http://localhost/api/account/saved-parcels", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ koId: 1723, parcelNumber: "699" }),
      })
    )
    expect(d.status).toBe(200)
    const dJson = (await d.json()) as { ok: boolean }
    expect(dJson.ok).toBe(true)
  })
})
