import { NextRequest } from "next/server"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/auth", () => ({
  getSessionSSR: vi.fn().mockResolvedValue(null),
}))

import {
  DELETE as apiKeysDelete,
  GET as apiKeysGet,
  POST as apiKeysPost,
} from "@/app/api/account/api-keys/route"
import { GET as workspaceGet } from "@/app/api/account/workspace/route"
import { signSummaryPdfToken } from "@/lib/pdf-token"
import {
  createEntitlementCookieValue,
  trackParcelInEntitlementCookie,
  verifyEntitlementCookieValue,
} from "@/lib/promo-entitlement"

describe("Sprint S29 security gates", () => {
  const origNodeEnv = process.env.NODE_ENV
  const origPromoSecret = process.env.PROMO_SIGNING_SECRET
  const origAuthSecret = process.env.BETTER_AUTH_SECRET

  afterEach(() => {
    vi.stubEnv("NODE_ENV", origNodeEnv ?? "test")
    if (origPromoSecret !== undefined) {
      process.env.PROMO_SIGNING_SECRET = origPromoSecret
    } else {
      delete process.env.PROMO_SIGNING_SECRET
    }
    if (origAuthSecret !== undefined) {
      process.env.BETTER_AUTH_SECRET = origAuthSecret
    } else {
      delete process.env.BETTER_AUTH_SECRET
    }
  })

  it("rejects /api/account/workspace and /api/account/api-keys with 401 without a verified session (even with forged gp_account_email cookie)", async () => {
    const forgedHeaders = { cookie: "gp_account_email=victim@podjetje.si" }

    const wsRes = await workspaceGet(
      new NextRequest("http://localhost/api/account/workspace", {
        headers: forgedHeaders,
      })
    )
    expect(wsRes.status).toBe(401)

    const keysGetRes = await apiKeysGet(
      new NextRequest("http://localhost/api/account/api-keys", {
        headers: forgedHeaders,
      })
    )
    expect(keysGetRes.status).toBe(401)

    const keysPostRes = await apiKeysPost(
      new NextRequest("http://localhost/api/account/api-keys", {
        method: "POST",
        headers: { ...forgedHeaders, "content-type": "application/json" },
        body: JSON.stringify({ label: "attacker-key" }),
      })
    )
    expect(keysPostRes.status).toBe(401)

    const keysDelRes = await apiKeysDelete(
      new NextRequest("http://localhost/api/account/api-keys", {
        method: "DELETE",
        headers: { ...forgedHeaders, "content-type": "application/json" },
        body: JSON.stringify({ id: "key-1" }),
      })
    )
    expect(keysDelRes.status).toBe(401)
  })

  it("enforces maxUnlocks = 3 cap and locks out a 4th distinct parcel", () => {
    const c1 = createEntitlementCookieValue("ANZE-DEMO", "all", ["1735:118"], 3)
    const t2 = trackParcelInEntitlementCookie(c1, "1736:412/3")
    expect(t2.valid).toBe(true)
    expect(t2.updatedCookieValue).toBeTruthy()

    const t3 = trackParcelInEntitlementCookie(
      t2.updatedCookieValue,
      "1753:1048/2"
    )
    expect(t3.valid).toBe(true)
    expect(t3.updatedCookieValue).toBeTruthy()

    // Already unlocked parcel stays valid
    const recheck = verifyEntitlementCookieValue(
      t3.updatedCookieValue,
      "1735:118"
    )
    expect(recheck.valid).toBe(true)

    // 4th distinct parcel is locked out
    const fourth = trackParcelInEntitlementCookie(
      t3.updatedCookieValue,
      "2605:999/1"
    )
    expect(fourth.valid).toBe(false)
  })

  it("fails closed in pdf-token.ts in production without a >=32-char secret", () => {
    vi.stubEnv("NODE_ENV", "production")
    delete process.env.PROMO_SIGNING_SECRET
    delete process.env.BETTER_AUTH_SECRET

    expect(() => signSummaryPdfToken(1735, "118")).toThrow(/required/)
  })
})
