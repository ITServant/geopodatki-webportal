import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mockAuthorize = vi.fn()
const mockSqlQuery = vi.fn()

vi.mock("@/lib/operator-auth", () => ({
  authorizeControlPlaneOperator: (...args: unknown[]) => mockAuthorize(...args),
}))

vi.mock("@/lib/ops-db", () => ({
  getOpsSqlExecutor: vi.fn(() => ({
    query: (...args: unknown[]) => mockSqlQuery(...args),
  })),
}))

import { GET, PATCH } from "../route"

describe("/api/ops/contacts", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("returns 401 when operator is unauthenticated", async () => {
    mockAuthorize.mockResolvedValue({
      authorized: false,
      status: 401,
      reason: "Unauthorized",
    })

    const res = await GET(
      new NextRequest("https://admin.geopodatki.si/api/ops/contacts")
    )
    expect(res.status).toBe(401)
  })

  it("returns 403 on PATCH when Origin header mismatches Host", async () => {
    mockAuthorize.mockResolvedValue({
      authorized: true,
      operatorId: "op-1",
      role: "owner",
    })

    const res = await PATCH(
      new NextRequest("https://admin.geopodatki.si/api/ops/contacts", {
        method: "PATCH",
        headers: {
          host: "admin.geopodatki.si",
          origin: "https://evil.example",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          id: "00000000-0000-4000-8000-000000000001",
          status: "resolved",
        }),
      })
    )
    expect(res.status).toBe(403)
  })

  it("returns filtered contacts on GET and updates status/notes on PATCH", async () => {
    mockAuthorize.mockResolvedValue({
      authorized: true,
      operatorId: "op-1",
      role: "owner",
    })

    mockSqlQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: "00000000-0000-4000-8000-000000000001",
            category: "splosno",
            status: "new",
            full_name: "Ana Kovač",
            email: "ana@primer.si",
            phone: null,
            company_name: null,
            subject: "Test",
            message: "Vsebina",
            ko_id: 1723,
            parcel_number: "699",
            source_path: "/kontakt",
            assigned_to: null,
            internal_notes: null,
            replied_at: null,
            created_at: "2026-12-08T03:00:00Z",
            updated_at: "2026-12-08T03:00:00Z",
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ unread_count: 1 }] })

    const getRes = await GET(
      new NextRequest(
        "https://admin.geopodatki.si/api/ops/contacts?status=new&q=Ana"
      )
    )
    expect(getRes.status).toBe(200)
    const getJson = (await getRes.json()) as {
      contacts: { id: string }[]
      unreadCount: number
    }
    expect(getJson.contacts).toHaveLength(1)
    expect(getJson.unreadCount).toBe(1)

    mockSqlQuery.mockResolvedValueOnce({
      rows: [
        {
          id: "00000000-0000-4000-8000-000000000001",
          status: "resolved",
          internal_notes: "Odgovorjeno po e-pošti.",
        },
      ],
    })

    const patchRes = await PATCH(
      new NextRequest("https://admin.geopodatki.si/api/ops/contacts", {
        method: "PATCH",
        headers: {
          host: "admin.geopodatki.si",
          origin: "https://admin.geopodatki.si",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          id: "00000000-0000-4000-8000-000000000001",
          status: "resolved",
          internalNotes: "Odgovorjeno po e-pošti.",
          markReplied: true,
        }),
      })
    )
    expect(patchRes.status).toBe(200)
    const patchJson = (await patchRes.json()) as {
      ok: boolean
      contact: { status: string; internal_notes: string }
    }
    expect(patchJson.ok).toBe(true)
    expect(patchJson.contact.status).toBe("resolved")
  })
})
