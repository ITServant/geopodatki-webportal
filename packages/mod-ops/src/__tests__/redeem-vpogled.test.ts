import { describe, expect, it } from "vitest"

import type {
  PaymentPoolLike,
  PaymentSqlClient,
} from "../commands/mark-order-paid.js"
import { redeemVpogled } from "../commands/redeem-vpogled.js"

interface FakeState {
  creditsRemaining: number
  expiryDate: string | null
  membershipActive: boolean
  subSku: string | null
  usageUsed: number
  unlocks: { scopeKey: string; parcelEid: string; deep: boolean }[]
  ledgerDeltas: number[]
  queries: string[]
}

function makeTx(state: FakeState): PaymentPoolLike {
  const tx: PaymentSqlClient = {
    query: async <T = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[]
    ) => {
      state.queries.push(text)
      if (text.startsWith("SELECT tier_includes_deep_opn")) {
        const row = state.unlocks.find(
          (u) =>
            u.scopeKey === String(params?.[0]) &&
            u.parcelEid === String(params?.[1])
        )

        return {
          rows: (row ? [{ tier_includes_deep_opn: row.deep }] : []) as T[],
        }
      }
      if (text.includes("FROM ops.company_member")) {
        return { rows: (state.membershipActive ? [{ id: "m1" }] : []) as T[] }
      }
      if (
        text.includes("FROM ops.order_ext o") &&
        text.includes("price_version")
      ) {
        return {
          rows: (state.subSku
            ? [{ order_id: "o1", company_id: "c1", sku: state.subSku }]
            : []) as T[],
        }
      }
      if (
        text.includes("SELECT reports_used") &&
        text.includes("ops.b2b_usage_monthly")
      ) {
        return { rows: [{ reports_used: state.usageUsed }] as T[] }
      }
      if (text.includes("INSERT INTO ops.b2b_usage_monthly")) {
        state.usageUsed += 1

        return { rows: [] as T[] }
      }
      if (text.includes("FROM ops.credit_pack_balance")) {
        if (state.creditsRemaining <= 0) return { rows: [] as T[] }

        return {
          rows: [
            {
              id: "pack-1",
              credits_remaining: state.creditsRemaining,
            },
          ] as T[],
        }
      }
      if (text.includes("UPDATE ops.credit_pack_balance")) {
        const units = Number(params?.[1] ?? 1)
        state.creditsRemaining -= units

        return { rows: [{ credits_remaining: state.creditsRemaining }] as T[] }
      }
      if (text.includes("INSERT INTO ops.credit_pack_ledger")) {
        state.ledgerDeltas.push(Number(params?.[2] ?? 0))

        return { rows: [] as T[] }
      }
      if (text.includes("INSERT INTO ops.parcel_unlock")) {
        state.unlocks.push({
          scopeKey: String(params?.[0]),
          parcelEid: String(params?.[4]),
          deep: Boolean(params?.[5]),
        })

        return { rows: [] as T[] }
      }

      return { rows: [] as T[] }
    },
  }

  return {
    ...tx,
    withConnection: async <R>(fn: (pinned: PaymentSqlClient) => Promise<R>) =>
      fn(tx),
  }
}

function makeClient(state: FakeState): PaymentPoolLike {
  return makeTx(state) as unknown as PaymentPoolLike
}

describe("B2: atomic on-parcel vpogled redemption (D10/D11)", () => {
  const base = (over: Partial<FakeState> = {}): FakeState => ({
    creditsRemaining: 10,
    expiryDate: null,
    membershipActive: true,
    subSku: null,
    usageUsed: 0,
    unlocks: [],
    ledgerDeltas: [],
    queries: [],
    ...over,
  })

  it("never deducts twice on the same parcel (permanent idempotency)", async () => {
    const state = base({
      unlocks: [{ scopeKey: "user:u1", parcelEid: "1001000001", deep: false }],
    })
    const res = await redeemVpogled(makeClient(state), {
      userId: "u1",
      parcelEid: "1001000001",
      needsDeepOpn: false,
    })

    expect(res.kind).toBe("already_unlocked")
    expect(state.creditsRemaining).toBe(10)
    expect(state.ledgerDeltas).toEqual([])
  })

  it("debits pack_10 by -1 with actor row for a standard redemption", async () => {
    const state = base()
    const res = await redeemVpogled(makeClient(state), {
      userId: "u1",
      parcelEid: "1001000002",
      needsDeepOpn: false,
    })

    expect(res.kind).toBe("unlocked")
    expect(res.source).toBe("credit_pack")
    expect(res.units).toBe(1)
    expect(state.creditsRemaining).toBe(9)
    expect(state.ledgerDeltas).toEqual([-1])
    expect(state.unlocks).toHaveLength(1)
    expect(state.unlocks[0]?.deep).toBe(false)
  })

  it("debits -2 for bundle_deep_opn redemption and records tier_includes_deep_opn", async () => {
    const state = base()
    const res = await redeemVpogled(makeClient(state), {
      userId: "u1",
      parcelEid: "1001000003",
      needsDeepOpn: true,
    })

    expect(res.kind).toBe("unlocked")
    expect(res.units).toBe(2)
    expect(res.remainingCredits).toBe(8)
    expect(state.ledgerDeltas).toEqual([-2])
    expect(state.unlocks[0]?.deep).toBe(true)
  })

  it("increments Pro monthly quota (7/mo) and blocks deep_opn (matrix)", async () => {
    const state = base({ subSku: "b2b_pro_monthly" })
    const res = await redeemVpogled(makeClient(state), {
      userId: "u1",
      companyId: "c1",
      parcelEid: "1001000004",
      needsDeepOpn: false,
    })
    expect(res.kind).toBe("unlocked")
    expect(res.source).toBe("subscription")
    expect(res.quotaLimit).toBe(7)
    expect(state.usageUsed).toBe(1)

    const deepRes = await redeemVpogled(
      makeClient(base({ subSku: "b2b_pro_monthly" })),
      {
        userId: "u1",
        companyId: "c1",
        parcelEid: "1001000005",
        needsDeepOpn: true,
      }
    )
    expect(deepRes.kind).toBe("error")
    expect(deepRes.failure).toBe("deep_opn_not_included")
  })

  it("allows deep_opn on Pro+ and Studio tiers", async () => {
    for (const sku of ["b2b_pro_plus_monthly", "b2b_studio_annual"]) {
      const state = base({ subSku: sku })
      const res = await redeemVpogled(makeClient(state), {
        userId: "u1",
        companyId: "c1",
        parcelEid: `1001000006-${sku}`,
        needsDeepOpn: true,
      })
      expect(res.kind).toBe("unlocked")
      expect(res.source).toBe("subscription")
      expect(res.tier).toBe(
        sku.startsWith("b2b_studio") ? "studio" : "pro_plus"
      )
      expect(state.unlocks[0]?.deep).toBe(true)
    }
  })

  it("rejects when quota is exhausted (7/7 used) and no credit pack exists", async () => {
    const state = base({
      subSku: "b2b_pro_monthly",
      usageUsed: 7,
      creditsRemaining: 0,
    })
    const res = await redeemVpogled(makeClient(state), {
      userId: "u1",
      companyId: "c1",
      parcelEid: "1001000007",
      needsDeepOpn: false,
    })
    expect(res.kind).toBe("error")
    expect(res.failure).toBe("quota_exceeded")
    expect(state.usageUsed).toBe(7)
  })

  it("falls through to ops.credit_pack_balance when active subscriber hits monthly cap", async () => {
    const state = base({
      subSku: "b2b_pro_monthly",
      usageUsed: 7,
      creditsRemaining: 5,
    })
    const res = await redeemVpogled(makeClient(state), {
      userId: "u1",
      companyId: "c1",
      parcelEid: "1001000011",
      needsDeepOpn: false,
    })
    expect(res.kind).toBe("unlocked")
    expect(res.source).toBe("credit_pack")
    expect(res.units).toBe(1)
    expect(res.remainingCredits).toBe(4)
    expect(state.usageUsed).toBe(7)
    expect(state.creditsRemaining).toBe(4)
    expect(state.ledgerDeltas).toEqual([-1])
  })

  it("fails closed when the caller is not an active company member", async () => {
    const state = base({ subSku: "b2b_pro_monthly", membershipActive: false })
    const res = await redeemVpogled(makeClient(state), {
      userId: "u1",
      companyId: "c1",
      parcelEid: "1001000008",
      needsDeepOpn: false,
    })
    expect(res.kind).toBe("error")
    expect(res.failure).toBe("not_a_member")
    expect(state.usageUsed).toBe(0)
  })

  it("debits only 1 credit (not 2) and skips subscription quota increment on deep_opn upgrade", async () => {
    const packState = base({
      unlocks: [{ scopeKey: "user:u1", parcelEid: "1001000009", deep: false }],
    })
    const packRes = await redeemVpogled(makeClient(packState), {
      userId: "u1",
      parcelEid: "1001000009",
      needsDeepOpn: true,
    })
    expect(packRes.kind).toBe("unlocked")
    expect(packRes.units).toBe(1)
    expect(packState.creditsRemaining).toBe(9)
    expect(packState.ledgerDeltas).toEqual([-1])

    const subState = base({
      subSku: "b2b_pro_plus_monthly",
      usageUsed: 2,
      unlocks: [
        { scopeKey: "company:c1", parcelEid: "1001000010", deep: false },
      ],
    })
    const subRes = await redeemVpogled(makeClient(subState), {
      userId: "u1",
      companyId: "c1",
      parcelEid: "1001000010",
      needsDeepOpn: true,
    })
    expect(subRes.kind).toBe("unlocked")
    expect(subRes.units).toBe(0)
    expect(subState.usageUsed).toBe(2)
  })
})
