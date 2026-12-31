import { describe, expect, it } from "vitest"

import {
  ActiveSubscriptionExistsError,
  computeIso11649CheckDigits,
  createCheckoutOrder,
  CreditPackAuthRequiredError,
  formatRfReferenceDisplay,
  nextPaymentReferenceRf,
} from "../commands/create-checkout-order.js"
import type {
  PaymentPoolLike,
  PaymentSqlClient,
} from "../commands/mark-order-paid.js"

function withPinnedPool(tx: PaymentSqlClient): PaymentPoolLike {
  return {
    query: tx.query,
    withConnection: async <R>(fn: (pinned: PaymentSqlClient) => Promise<R>) =>
      fn(tx),
  }
}

function makeTxClient(): PaymentSqlClient & {
  queries: string[]
  setSeq: (n: number) => void
} {
  let seq = 1
  const queries: string[] = []
  const tx: PaymentSqlClient & {
    queries: string[]
    setSeq: (n: number) => void
  } = {
    queries,
    setSeq: (n: number) => {
      seq = n
    },
    query: async <T = Record<string, unknown>>(text: string) => {
      queries.push(text)
      if (text.includes("nextval('ops.payment_reference_seq')")) {
        return { rows: [{ seq }] as T[] }
      }

      return { rows: [] as T[] }
    },
  }

  return tx
}

describe("createCheckoutOrder (Sprint B1 unified checkout)", () => {
  it("computes ISO 11649 RF check digits that verify via mod-97", () => {
    const base = "2026000023"
    const check = computeIso11649CheckDigits(base)
    expect(check).toMatch(/^\d{2}$/)

    const remainder = BigInt(`${base}271500`) % 97n
    expect(98 - Number(remainder)).toBe(Number(check))

    expect(formatRfReferenceDisplay(`RF${check}${base}`)).toBe(
      `RF${check} 2026 0000 23`
    )
  })

  it("generates the next unique RF reference from ops.payment_reference_seq", async () => {
    const tx = makeTxClient()
    const rf = await nextPaymentReferenceRf(tx)

    expect(rf.normalized).toMatch(/^RF\d{2}\d{10}$/)
    expect(rf.display).toContain(`RF${rf.normalized.slice(2, 4)}`)
    expect(tx.queries[0]).toContain("ops.payment_reference_seq")
  })

  it("persists card order with pending incomplete subscription and amount_charged_cents", async () => {
    const tx = makeTxClient()
    const result = await createCheckoutOrder(withPinnedPool(tx), {
      orderId: "11111111-1111-4111-8111-111111111111",
      buyerType: "b2b",
      paymentMethod: "card",
      effectiveSku: "b2b_pro_plus_monthly",
      priceVersionId: "pv-1",
      amountChargedCents: 9900,
      taxRegime: "non_vat",
      isTestMode: false,
      userId: "user-1",
      companyId: "comp-1",
      acquisition: { channel: "b2b_checkout_first" },
    })

    expect(result.paymentState).toBe("pending")
    expect(result.proformaStatus).toBeNull()
    expect(result.paymentReferenceRf).toBeNull()
    expect(
      tx.queries.some((q: string) => q.includes("INSERT INTO ops.order_ext"))
    ).toBe(true)
    expect(
      tx.queries.some((q: string) => q.includes("INSERT INTO ops.subscription"))
    ).toBe(true)
  })

  it("persists SEPA order with awaiting_payment proforma, RF reference and pending subscription", async () => {
    const tx = makeTxClient()
    const result = await createCheckoutOrder(withPinnedPool(tx), {
      orderId: "22222222-2222-4222-8222-222222222222",
      buyerType: "b2b",
      paymentMethod: "bank_transfer",
      effectiveSku: "b2b_pro_plus_annual",
      priceVersionId: "pv-2",
      amountChargedCents: 95040,
      taxRegime: "non_vat",
      isTestMode: false,
      userId: "user-2",
      companyId: "comp-2",
      acquisition: { channel: "b2b_checkout_first" },
    })

    expect(result.paymentState).toBe("awaiting_bank_transfer")
    expect(result.proformaStatus).toBe("awaiting_payment")
    expect(result.paymentReferenceRf).toMatch(/^RF\d{2}\d{10}$/)
    expect(tx.queries.some((q: string) => q.includes("proforma_status"))).toBe(
      true
    )
    expect(
      tx.queries.some((q: string) => q.includes("payment_reference_rf"))
    ).toBe(true)
  })

  it("rejects duplicate active subscription for the same company in the same payment mode", async () => {
    const queries: string[] = []
    const tx: PaymentSqlClient = {
      query: async <T = Record<string, unknown>>(text: string) => {
        queries.push(text)
        if (text.includes("FROM ops.subscription")) {
          return { rows: [{ id: "existing-sub-1" }] as T[] }
        }

        return { rows: [] as T[] }
      },
    }

    await expect(
      createCheckoutOrder(withPinnedPool(tx), {
        orderId: "33333333-3333-4333-8333-333333333333",
        buyerType: "b2b",
        paymentMethod: "card",
        effectiveSku: "b2b_pro_monthly",
        priceVersionId: "pv-3",
        amountChargedCents: 4900,
        taxRegime: "non_vat",
        isTestMode: true,
        userId: "user-3",
        companyId: "comp-3",
        acquisition: { channel: "b2b_checkout_first" },
      })
    ).rejects.toThrow(ActiveSubscriptionExistsError)

    expect(queries.some((q) => q.includes("INSERT INTO ops.order_ext"))).toBe(
      false
    )
  })

  it("rejects duplicate active personal subscription (company_id IS NULL)", async () => {
    const queries: string[] = []
    const tx: PaymentSqlClient = {
      query: async <T = Record<string, unknown>>(text: string) => {
        queries.push(text)
        if (text.includes("FROM ops.subscription")) {
          return { rows: [{ id: "existing-personal-sub" }] as T[] }
        }

        return { rows: [] as T[] }
      },
    }

    await expect(
      createCheckoutOrder(withPinnedPool(tx), {
        orderId: "44444444-4444-4444-8444-444444444444",
        buyerType: "b2b",
        paymentMethod: "card",
        effectiveSku: "b2b_pro_monthly",
        priceVersionId: "pv-4",
        amountChargedCents: 4900,
        taxRegime: "non_vat",
        isTestMode: false,
        userId: "user-4",
        companyId: null,
        acquisition: { channel: "b2b_checkout_first" },
      })
    ).rejects.toThrow(ActiveSubscriptionExistsError)

    expect(queries.some((q) => q.includes("company_id IS NULL"))).toBe(true)
  })

  it("settles promo_100 synchronously at 0 € with an ops.order_ext audit row", async () => {
    const tx = makeTxClient()
    const result = await createCheckoutOrder(withPinnedPool(tx), {
      orderId: "33333333-3333-4333-8333-333333333333",
      buyerType: "b2c",
      paymentMethod: "promo_100",
      effectiveSku: "bundle_pdf_dxf",
      priceVersionId: "pv-3",
      amountChargedCents: 0,
      taxRegime: "non_vat",
      isTestMode: true,
      promoCodeId: "promo-1",
      promoCode: "PRIJATELJ100",
      acquisition: { channel: "promo_100", promoCode: "PRIJATELJ100" },
    })

    expect(result.paymentState).toBe("paid")
    expect(result.proformaStatus).toBe("not_applicable")
    expect(
      tx.queries.some((q: string) => q.includes("INSERT INTO ops.order_ext"))
    ).toBe(true)
  })

  it("creates a pending credit-pack balance row (0 credits until paid) for pack_10", async () => {
    const tx = makeTxClient()
    await createCheckoutOrder(withPinnedPool(tx), {
      orderId: "44444444-4444-4444-8444-444444444444",
      buyerType: "b2c",
      paymentMethod: "card",
      effectiveSku: "pack_10",
      priceVersionId: "pv-4",
      amountChargedCents: 13900,
      taxRegime: "non_vat",
      isTestMode: false,
      userId: "user-3",
      creditsTotal: 10,
    })

    const balanceSql = tx.queries.find((q: string) =>
      q.includes("INSERT INTO ops.credit_pack_balance")
    )
    expect(balanceSql).toBeDefined()
    expect(balanceSql).toContain("credits_total")
    expect(balanceSql).toContain("ON CONFLICT (order_id) DO NOTHING")
  })

  it("rejects guest (!userId) credit-pack checkout with CreditPackAuthRequiredError", async () => {
    const tx = makeTxClient()
    await expect(
      createCheckoutOrder(withPinnedPool(tx), {
        orderId: "55555555-5555-4555-8555-555555555555",
        buyerType: "b2c",
        paymentMethod: "card",
        effectiveSku: "pack_5",
        priceVersionId: "pv-5",
        amountChargedCents: 7900,
        taxRegime: "non_vat",
        isTestMode: false,
        userId: null,
        creditsTotal: 5,
      })
    ).rejects.toThrow(CreditPackAuthRequiredError)

    expect(
      tx.queries.some((q: string) => q.includes("INSERT INTO ops.order_ext"))
    ).toBe(false)
  })
})
