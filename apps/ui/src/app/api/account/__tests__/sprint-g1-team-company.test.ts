import { createHash } from "node:crypto"

import type * as RepoDb from "@repo/db"
import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mockGetSessionSSR = vi.fn()
const mockQuery = vi.fn()

vi.mock("@/lib/auth", () => ({
  getSessionSSR: (...args: unknown[]) => mockGetSessionSSR(...args),
}))

vi.mock("@/lib/geo-db", () => ({
  getGeoPool: () => null,
}))

vi.mock("@/lib/s3-storage", () => ({
  deleteObjectKey: vi.fn(),
  getObjectBuffer: vi.fn().mockResolvedValue(null),
  putObjectBuffer: vi.fn(),
  validatePartnerLogoBuffer: vi.fn(),
}))

vi.mock("@repo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof RepoDb>()

  return {
    ...actual,
    getAppDb: () => ({
      $client: {
        query: mockQuery,
        connect: async () => ({ query: mockQuery, release: () => {} }),
      },
    }),
  }
})

import { GET as getApiKeys } from "../api-keys/route"
import { POST as postBillingPortal } from "../billing-portal/route"
import { GET as getBrand, POST as postBrand } from "../brand/route"
import { DELETE as deleteCompany } from "../companies/route"
import { POST as acceptInvite } from "../company/members/accept/route"
import { PATCH as patchMember } from "../company/members/route"
import { PATCH as patchBillingCompany } from "../subscription/billing-company/route"
import { POST as cancelSubscription } from "../subscription/cancel/route"
import { GET as getWorkspace } from "../workspace/route"

function makeJsonReq(url: string, method: string, body: unknown): NextRequest {
  return new NextRequest(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  })
}

describe("Sprint G1 — Team invites, roles, billing locks, company reads & guards", () => {
  beforeEach(() => {
    process.env.DATABASE_URL_APP = "postgres://mock/app"
    process.env.STRIPE_SECRET_KEY = "sk_test_mock"
    mockGetSessionSSR.mockReset()
    mockQuery.mockReset()
    mockGetSessionSSR.mockResolvedValue({
      user: {
        id: "user-member-1",
        email: "invitee@example.si",
        emailVerified: true,
        name: "Test Member",
      },
    })
  })

  it("accepts a valid invite token, hashes with SHA-256, and binds user_id", async () => {
    const rawToken = "a".repeat(32)
    const expectedHash = createHash("sha256").update(rawToken).digest("hex")

    mockQuery.mockImplementation(async (sql: string) => {
      if (
        sql.includes("FROM ops.company_member") &&
        sql.includes("invite_token_hash")
      ) {
        return {
          rows: [
            {
              id: "cm-1",
              company_id: "comp-1",
              invited_email: "invitee@example.si",
              role: "moderator",
              status: "invited",
            },
          ],
        }
      }

      return { rows: [] }
    })

    const res = await acceptInvite(
      makeJsonReq(
        "http://localhost/api/account/company/members/accept",
        "POST",
        {
          token: rawToken,
        }
      )
    )
    expect(res.status).toBe(200)
    const data = (await res.json()) as {
      ok: boolean
      companyId: string
      role: string
    }
    expect(data).toEqual({ ok: true, companyId: "comp-1", role: "moderator" })
    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining("WHERE invite_token_hash = $1"),
      [expectedHash]
    )
    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining("invite_token_hash = NULL"),
      ["cm-1", "user-member-1"]
    )
  })

  it("rejects invite acceptance on email mismatch (403)", async () => {
    mockQuery.mockImplementation(async (sql: string) => {
      if (
        sql.includes("FROM ops.company_member") &&
        sql.includes("invite_token_hash")
      ) {
        return {
          rows: [
            {
              id: "cm-2",
              company_id: "comp-1",
              invited_email: "other@example.si",
              role: "member",
              status: "invited",
            },
          ],
        }
      }

      return { rows: [] }
    })

    const res = await acceptInvite(
      makeJsonReq(
        "http://localhost/api/account/company/members/accept",
        "POST",
        {
          token: "b".repeat(32),
        }
      )
    )
    expect(res.status).toBe(403)
  })

  it("allows owner to set member role to moderator/admin/member", async () => {
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("WHERE company_id = $1 AND user_id = $2")) {
        return {
          rows: [{ id: "cm-owner", company_id: "comp-1", role: "owner" }],
        }
      }
      if (sql.includes("WHERE id = $1 AND company_id = $2")) {
        return {
          rows: [{ id: "cm-target", company_id: "comp-1", role: "member" }],
        }
      }

      return { rows: [] }
    })

    const res = await patchMember(
      makeJsonReq("http://localhost/api/account/company/members", "PATCH", {
        action: "set_role",
        companyId: "comp-1",
        memberId: "cm-target",
        role: "moderator",
      })
    )
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, role: "moderator" })
  })

  it("prevents admin from promoting another member to admin (403)", async () => {
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("WHERE company_id = $1 AND user_id = $2")) {
        return {
          rows: [{ id: "cm-admin", company_id: "comp-1", role: "admin" }],
        }
      }
      if (sql.includes("WHERE id = $1 AND company_id = $2")) {
        return {
          rows: [{ id: "cm-target", company_id: "comp-1", role: "member" }],
        }
      }

      return { rows: [] }
    })

    const res = await patchMember(
      makeJsonReq("http://localhost/api/account/company/members", "PATCH", {
        action: "set_role",
        companyId: "comp-1",
        memberId: "cm-target",
        role: "admin",
      })
    )
    expect(res.status).toBe(403)
  })

  it("returns 403 on billing-portal, subscription/cancel, and subscription/billing-company for non-owner", async () => {
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("FROM ops.company_member")) {
        return { rows: [{ role: "admin" }] }
      }

      return { rows: [] }
    })

    const r1 = await postBillingPortal(
      makeJsonReq("http://localhost/api/account/billing-portal", "POST", {})
    )
    const r2 = await cancelSubscription(
      makeJsonReq(
        "http://localhost/api/account/subscription/cancel",
        "POST",
        {}
      )
    )
    const r3 = await patchBillingCompany(
      makeJsonReq(
        "http://localhost/api/account/subscription/billing-company",
        "PATCH",
        { billingCompanyId: null }
      )
    )
    expect(r1.status).toBe(403)
    expect(r2.status).toBe(403)
    expect(r3.status).toBe(403)
  })

  it("returns company-scoped orders, brand, and api-keys for active members", async () => {
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("FROM ops.api_key")) {
        expect(sql).toContain("ops.company_member cm1")

        return {
          rows: [
            {
              id: "k-1",
              label: "Company Key",
              prefix: "gp_live_abc123",
              created_at: "2026-12-01T00:00:00Z",
              request_count: 5,
              revoked_at: null,
            },
          ],
        }
      }
      if (sql.includes("FROM ops.partner_brand")) {
        expect(sql).toContain("company_id IN")

        return {
          rows: [
            {
              id: "b-1",
              mode: "co_brand",
              display_name: "Geodetski Biro d.o.o.",
              subtitle: null,
              footer_contact: null,
              accent_hex: "#B4532A",
              logo_s3_key: null,
              logo_mime: null,
              logo_bytes: null,
              updated_at: "2026-12-01T00:00:00Z",
            },
          ],
        }
      }
      if (sql.includes("FROM ops.order_ext o")) {
        if (sql.includes("SELECT pv.sku")) {
          return { rows: [{ sku: "b2b_pro_plus_monthly" }] }
        }
        if (sql.includes("ao.invoice_number")) {
          expect(sql).toContain("o.company_id IN")
        }

        return { rows: [] }
      }
      if (sql.includes("FROM ops.company_member cm")) {
        return {
          rows: [
            {
              id: "cm-1",
              company_id: "comp-1",
              role: "member",
              legal_name: "Geodetski Biro d.o.o.",
            },
          ],
        }
      }
      if (sql.includes("FROM ops.company_member")) {
        return { rows: [{ role: "member" }] }
      }

      return { rows: [] }
    })

    const apiRes = await getApiKeys(
      new NextRequest("http://localhost/api/account/api-keys")
    )
    expect(apiRes.status).toBe(200)
    expect(((await apiRes.json()) as { keys: unknown[] }).keys).toHaveLength(1)

    const brandGetRes = await getBrand(
      new NextRequest("http://localhost/api/account/brand")
    )
    expect(brandGetRes.status).toBe(200)
    const brandData = (await brandGetRes.json()) as {
      tier: string
      brand: { displayName: string }
    }
    expect(brandData.tier).toBe("pro_plus")
    expect(brandData.brand.displayName).toBe("Geodetski Biro d.o.o.")

    const brandPostRes = await postBrand(
      new NextRequest("http://localhost/api/account/brand", { method: "POST" })
    )
    expect(brandPostRes.status).toBe(403)

    const wsRes = await getWorkspace(
      new NextRequest("http://localhost/api/account/workspace")
    )
    expect(wsRes.status).toBe(200)
  })

  it("blocks DELETE /api/account/companies with 409 for last company", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ cnt: 1 }] })
    const res = await deleteCompany(
      new NextRequest(
        "http://localhost/api/account/companies?companyId=00000000-0000-4000-8000-000000000010",
        { method: "DELETE" }
      )
    )
    expect(res.status).toBe(409)
  })

  it("blocks DELETE /api/account/companies with 409 for active billing company", async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ cnt: 2 }] })
      .mockResolvedValueOnce({ rows: [{ "?column?": 1 }] })
    const res = await deleteCompany(
      new NextRequest(
        "http://localhost/api/account/companies?companyId=00000000-0000-4000-8000-000000000010",
        { method: "DELETE" }
      )
    )
    expect(res.status).toBe(409)
  })
})
