import { NextRequest, NextResponse } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mockQuery = vi.fn()

vi.mock("@repo/db", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()

  return {
    ...actual,
    getAppDb: () => ({
      $client: { query: mockQuery },
    }),
  }
})

import {
  acquireApiKeyConcurrencyLease,
  resetApiKeyBurstLimiter,
  TIER_BURST_LIMITS,
  TIER_CONCURRENCY_LIMITS,
  TIER_MONTHLY_QUOTAS,
  withOpsApiKeyGuard,
} from "../api-key-auth"
import { isGeoConnectivityError, UI_GEO_STATEMENT_TIMEOUT_MS } from "../geo-db"

function makeReq(apiKey?: string): NextRequest {
  const headers = new Headers()
  if (apiKey !== undefined) {
    headers.set("x-api-key", apiKey)
  }

  return new NextRequest(
    "https://geopodatki.si/api/parcels/lookup?ko=1736&st=1",
    {
      headers,
    }
  )
}

describe("api-key-auth & geo-db circuit breaker", () => {
  const prevAppUrl = process.env.DATABASE_URL_APP

  beforeEach(() => {
    process.env.DATABASE_URL_APP =
      "postgres://example:example@localhost:5432/app"
    resetApiKeyBurstLimiter()
    mockQuery.mockReset()
  })

  afterEach(() => {
    if (prevAppUrl !== undefined) {
      process.env.DATABASE_URL_APP = prevAppUrl
    } else {
      delete process.env.DATABASE_URL_APP
    }
  })

  it("uses reduced quota/burst/concurrency constants", () => {
    expect(TIER_MONTHLY_QUOTAS.pro).toBe(500)
    expect(TIER_MONTHLY_QUOTAS.pro_plus).toBe(2000)
    expect(TIER_MONTHLY_QUOTAS.studio).toBe(5000)
    expect(TIER_BURST_LIMITS.pro).toBe(15)
    expect(TIER_BURST_LIMITS.pro_plus).toBe(30)
    expect(TIER_BURST_LIMITS.studio).toBe(60)
    expect(TIER_CONCURRENCY_LIMITS.pro).toBe(2)
    expect(TIER_CONCURRENCY_LIMITS.pro_plus).toBe(4)
    expect(TIER_CONCURRENCY_LIMITS.studio).toBe(8)
  })

  it("allows anonymous browser requests through untouched without querying DB", async () => {
    const res = await withOpsApiKeyGuard(makeReq(), async () =>
      NextResponse.json({ ok: true })
    )
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(mockQuery).not.toHaveBeenCalled()
  })

  it("returns 401 for an invalid or revoked x-api-key and uses valid SQL schema columns", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] })

    const res = await withOpsApiKeyGuard(makeReq("gp_live_bad"), async () =>
      NextResponse.json({ ok: true })
    )
    expect(res.status).toBe(401)
    expect(mockQuery).toHaveBeenCalledTimes(1)

    const sql = String(mockQuery.mock.calls[0]?.[0] ?? "")
    expect(sql).toContain("cm.user_id = k.user_id")
    expect(sql).not.toContain("claimed_user_id")
    expect(sql).toContain(
      "JOIN pricing.price_version pv ON pv.id = o.price_version_id"
    )
    expect(sql).toContain("pv.sku = 'b2b_pro_prepaid_6m'")
    expect(sql).not.toContain("o.sku")
    expect(sql).toContain("COALESCE(s.is_test_mode, false) = false")
    expect(sql).toContain("COALESCE(o.is_test_mode, false) = false")
  })

  it("logs unexpected SQL errors without exposing the raw API key", async () => {
    const sqlErr = new Error("relation does not exist")
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    mockQuery.mockRejectedValueOnce(sqlErr)

    const rawKey = "gp_live_secret_do_not_log"
    const res = await withOpsApiKeyGuard(makeReq(rawKey), async () =>
      NextResponse.json({ ok: true })
    )

    expect(res.status).toBe(401)
    expect(consoleSpy).toHaveBeenCalledWith(
      "[api-key-auth] validateOpsApiKey SQL error",
      sqlErr
    )
    const loggedText = consoleSpy.mock.calls.flat().map(String).join(" ")
    expect(loggedText).not.toContain(rawKey)
    consoleSpy.mockRestore()
  })

  it("returns 403 for a valid x-api-key with no active entitlement", async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          id: "key-1",
          user_id: "user-1",
          active_sku: null,
          has_prepaid_6m: false,
          institutional_company_id: null,
          institutional_api_cap: null,
        },
      ],
    })

    const res = await withOpsApiKeyGuard(makeReq("gp_live_free"), async () =>
      NextResponse.json({ ok: true })
    )
    expect(res.status).toBe(403)
  })

  it("returns 429 with Retry-After and X-RateLimit headers when monthly quota is exceeded", async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: "key-pro",
            user_id: "user-pro",
            active_sku: "b2b_pro_monthly",
            has_prepaid_6m: false,
            institutional_company_id: null,
            institutional_api_cap: null,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] }) // atomic upsert hits limit

    const res = await withOpsApiKeyGuard(makeReq("gp_live_pro"), async () =>
      NextResponse.json({ ok: true })
    )
    expect(res.status).toBe(429)
    expect(res.headers.get("Retry-After")).toBeTruthy()
    expect(res.headers.get("X-RateLimit-Limit")).toBe("500")
    expect(res.headers.get("X-RateLimit-Remaining")).toBe("0")
  })

  it("returns 200 with rate-limit headers and releases concurrency lease in finally", async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: "key-pro-ok",
            user_id: "user-pro-ok",
            active_sku: "b2b_pro_monthly",
            has_prepaid_6m: false,
            institutional_company_id: null,
            institutional_api_cap: null,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ requests_used: 12 }] })

    const res = await withOpsApiKeyGuard(makeReq("gp_live_pro_ok"), async () =>
      NextResponse.json({ ok: true })
    )
    expect(res.status).toBe(200)
    expect(res.headers.get("X-RateLimit-Limit")).toBe("15")
    expect(res.headers.get("X-RateLimit-Monthly-Limit")).toBe("500")
    expect(res.headers.get("X-RateLimit-Monthly-Remaining")).toBe("488")

    // Lease was released so we can acquire both pro concurrency slots.
    const l1 = acquireApiKeyConcurrencyLease("key-pro-ok", "pro")
    const l2 = acquireApiKeyConcurrencyLease("key-pro-ok", "pro")
    const l3 = acquireApiKeyConcurrencyLease("key-pro-ok", "pro")
    expect(l1.allowed).toBe(true)
    expect(l2.allowed).toBe(true)
    expect(l3.allowed).toBe(false)
    l1.release()
    l2.release()
  })

  it("excludes SQLSTATE 57014 statement timeouts from tripping the geo circuit breaker", () => {
    expect(UI_GEO_STATEMENT_TIMEOUT_MS).toBe(15_000)

    const timeoutErr = Object.assign(
      new Error("canceling statement due to statement timeout"),
      { code: "57014" }
    )
    expect(isGeoConnectivityError(timeoutErr)).toBe(false)
    expect(
      isGeoConnectivityError(
        new Error("canceling statement due to statement timeout")
      )
    ).toBe(false)
    expect(isGeoConnectivityError(new Error("connect ECONNREFUSED"))).toBe(true)
  })
})
