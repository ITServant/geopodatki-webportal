import { describe, expect, it } from "vitest"

import { runSepaProformaLifecycle } from "../sepa-proforma-lifecycle.js"

describe("SEPA proforma expiration email (order_expired)", () => {
  it("enqueues order_expired when an unpaid SEPA order expires", async () => {
    const queries: { text: string; params?: readonly unknown[] }[] = []
    const sql = async <T = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[]
    ): Promise<readonly T[]> => {
      queries.push({ text, params })
      if (text.includes("FROM ops.order_ext")) {
        return [
          {
            order_id: "99999999-9999-4999-8999-999999999999",
            proforma_status: "awaiting_payment",
            created_at: "2026-12-01T10:00:00.000Z",
            expires_at: "2026-12-16T10:00:00.000Z",
            reminder_sent_at: "2026-12-13T10:00:00.000Z",
            payment_reference_rf: "RF122026000099",
            unit_amount_cents: 4900,
            buyer_email: "kupec@example.si",
          },
        ] as T[]
      }
      if (text.includes("INSERT INTO core.job_queue")) {
        return [{ id: 1 }] as T[]
      }

      return [] as T[]
    }

    const res = await runSepaProformaLifecycle({
      sql,
      now: new Date("2026-12-20T10:00:00.000Z"),
    })

    expect(res).toEqual({ reminded: 0, expired: 1 })
    const emailInsert = queries.find((q) =>
      q.text.includes("INSERT INTO core.job_queue")
    )
    expect(emailInsert).toBeDefined()
    const payload = JSON.parse(String(emailInsert?.params?.[1] ?? "{}")) as {
      to?: string
      templatePayload?: { template?: string; orderId?: string }
    }
    expect(payload.to).toBe("kupec@example.si")
    expect(payload.templatePayload?.template).toBe("order_expired")
    expect(payload.templatePayload?.orderId).toBe(
      "99999999-9999-4999-8999-999999999999"
    )
  })
})
