import { describe, expect, it } from "vitest"

import {
  OutboxDispatcher,
  type OutboxSqlClient,
  pruneDispatchedOutboxEvents,
} from "../outbox/index.js"

describe("OutboxDispatcher", () => {
  it("increments attempts and leaves dispatched_at NULL when a subscriber throws, and respects kill switch", async () => {
    const rows = [
      {
        id: "evt-1",
        brand_id: "brand-alpha",
        schema_version: 1,
        event_type: "commerce.order_settled",
        aggregate_type: "order",
        aggregate_id: "ord-1",
        payload: { orderId: "ord-1", totalMinor: 1000, currency: "EUR" },
        occurred_at: "2026-11-18T10:00:00.000Z",
        attempts: 0,
        dispatched_at: null as string | null,
        last_error: null as string | null,
      },
    ]

    const mockSql: OutboxSqlClient = {
      query: async <T = Record<string, unknown>>(
        sql: string,
        params: unknown[] = []
      ) => {
        if (sql.includes("FROM core.domain_events")) {
          return { rows: rows as unknown as T[], rowCount: rows.length }
        }

        if (sql.includes("SET attempts = attempts + 1")) {
          const [id, err] = params as [string, string]
          const target = rows.find((r) => r.id === id)

          if (target) {
            target.attempts += 1
            target.last_error = err
          }
        }

        if (sql.includes("SET dispatched_at = NOW()")) {
          const [id] = params as [string]
          const target = rows.find((r) => r.id === id)

          if (target) {
            target.dispatched_at = "2026-11-18T10:01:00.000Z"
            target.last_error = null
          }
        }

        return { rows: [] as T[], rowCount: 1 }
      },
    }

    const chaosDispatcher = new OutboxDispatcher({
      subscribers: [
        {
          id: "crm",
          handle: async () => {
            throw new Error("Simulated downstream CRM failure")
          },
        },
      ],
    })

    const chaosSummary = await chaosDispatcher.drainBrandBatch(
      mockSql,
      "brand-alpha"
    )

    expect(chaosSummary.claimed).toBe(1)
    expect(chaosSummary.dispatched).toBe(0)
    expect(chaosSummary.failed).toBe(1)
    expect(rows[0]?.attempts).toBe(1)
    expect(rows[0]?.dispatched_at).toBeNull()
    expect(rows[0]?.last_error).toContain("Simulated downstream CRM failure")

    const killSwitchDispatcher = new OutboxDispatcher({
      disabledSubscribersEnv: "crm",
      subscribers: [
        {
          id: "crm",
          handle: async () => {
            throw new Error("Should not be called when disabled")
          },
        },
      ],
    })

    const skippedSummary = await killSwitchDispatcher.drainBrandBatch(
      mockSql,
      "brand-alpha"
    )

    expect(skippedSummary.skippedSubscribers).toEqual(["crm"])
    expect(skippedSummary.dispatched).toBe(1)
    expect(rows[0]?.dispatched_at).not.toBeNull()
  })

  it("dead-letters an event when attempts + 1 reaches 5", async () => {
    let deadLettered = false

    const mockSql: OutboxSqlClient = {
      query: async <T = Record<string, unknown>>(sql: string) => {
        if (sql.includes("FROM core.domain_events")) {
          return {
            rows: [
              {
                id: "evt-dlq",
                brand_id: "brand-alpha",
                schema_version: 1,
                event_type: "commerce.order_settled",
                aggregate_type: "order",
                aggregate_id: "ord-dlq",
                payload: {
                  orderId: "ord-dlq",
                  totalMinor: 500,
                  currency: "EUR",
                },
                occurred_at: "2026-11-18T10:00:00.000Z",
                attempts: 4,
              },
            ] as unknown as T[],
            rowCount: 1,
          }
        }

        if (sql.includes("dead_lettered_at = CASE")) {
          deadLettered = true
        }

        return { rows: [] as T[], rowCount: 1 }
      },
    }

    const failingDispatcher = new OutboxDispatcher({
      subscribers: [
        {
          id: "crm",
          handle: async () => {
            throw new Error("Persistent failure")
          },
        },
      ],
    })

    const summary = await failingDispatcher.drainBrandBatch(
      mockSql,
      "brand-alpha"
    )

    expect(summary.failed).toBe(1)
    expect(deadLettered).toBe(true)
  })

  it("prunes dispatched outbox events older than 395 days for a brand", async () => {
    let capturedSql = ""
    let capturedParams: unknown[] = []

    const mockSql: OutboxSqlClient = {
      query: async <T = Record<string, unknown>>(
        sql: string,
        params: unknown[] = []
      ) => {
        capturedSql = sql
        capturedParams = params

        return { rows: [] as T[], rowCount: 4 }
      },
    }

    const deleted = await pruneDispatchedOutboxEvents(
      mockSql,
      "brand-alpha",
      395
    )

    expect(deleted).toBe(4)
    expect(capturedSql).toContain("DELETE FROM core.domain_events")
    expect(capturedSql).toContain("brand_id = $1")
    expect(capturedSql).toContain("dispatched_at IS NOT NULL")
    expect(capturedParams).toEqual(["brand-alpha", 395])
  })
})
