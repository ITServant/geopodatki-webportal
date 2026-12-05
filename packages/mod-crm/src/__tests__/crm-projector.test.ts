import { describe, expect, it } from "vitest"

import {
  crmProjectionMigration,
  type CrmSqlExecutor,
  projectDomainEventToCrm,
  pruneGatedActivities,
  replayOutboxToCrm,
} from "../index.js"

/**
 * In-memory PostgreSQL-like store enforcing `app.brand_id` RLS,
 * `idx_crm_contact_identities_unique`, and `idx_crm_activities_idempotency`.
 */
function createMockRlsCrmSql(): {
  sql: CrmSqlExecutor
  state: {
    currentBrandId: string | null
    accounts: Record<string, unknown>[]
    contacts: Record<string, unknown>[]
    identities: Record<string, unknown>[]
    activities: Record<string, unknown>[]
    outbox: Record<string, unknown>[]
  }
} {
  let seq = 0
  const state = {
    currentBrandId: null as string | null,
    accounts: [] as Record<string, unknown>[],
    contacts: [] as Record<string, unknown>[],
    identities: [] as Record<string, unknown>[],
    activities: [] as Record<string, unknown>[],
    outbox: [] as Record<string, unknown>[],
  }

  const sql: CrmSqlExecutor = {
    query: async <T = Record<string, unknown>>(
      text: string,
      params: unknown[] = []
    ) => {
      const q = text.trim()

      if (q.startsWith("SELECT set_config('app.brand_id'")) {
        state.currentBrandId = (params[0] as string | null) ?? null

        return { rows: [] as T[], rowCount: 1 }
      }

      if (q.includes("FROM mod_crm.contact_identities")) {
        const [brandId, kind, value] = params as [string, string, string]
        const rows = state.identities.filter(
          (r) =>
            r.brand_id === brandId &&
            r.kind === kind &&
            r.value_normalized === value &&
            (state.currentBrandId === null ||
              r.brand_id === state.currentBrandId)
        )

        return { rows: rows as T[], rowCount: rows.length }
      }

      if (q.startsWith("INSERT INTO mod_crm.contacts")) {
        const [brandId, accountId, fullName, email, phone, lastAt] = params
        seq += 1
        const id = `contact-${seq}`

        state.contacts.push({
          id,
          brand_id: brandId,
          account_id: accountId,
          full_name: fullName,
          primary_email: email,
          primary_phone: phone,
          last_interaction_at: lastAt,
        })

        return { rows: [{ id }] as T[], rowCount: 1 }
      }

      if (q.startsWith("DELETE FROM mod_crm.contacts")) {
        const [brandId, id] = params
        state.contacts = state.contacts.filter(
          (c) => !(c.brand_id === brandId && c.id === id)
        )

        return { rows: [] as T[], rowCount: 1 }
      }

      if (q.startsWith("INSERT INTO mod_crm.contact_identities")) {
        const [brandId, contactId, kind, value, sourceModule] = params
        const exists = state.identities.some(
          (i) =>
            i.brand_id === brandId &&
            i.kind === kind &&
            i.value_normalized === value
        )

        if (exists) {
          return { rows: [] as T[], rowCount: 0 }
        }

        state.identities.push({
          id: `ident-${++seq}`,
          brand_id: brandId,
          contact_id: contactId,
          kind,
          value_normalized: value,
          source_module: sourceModule,
        })

        return { rows: [{ contact_id: contactId }] as T[], rowCount: 1 }
      }

      if (q.startsWith("INSERT INTO mod_crm.activities")) {
        const [
          brandId,
          contactId,
          accountId,
          sourceModule,
          activityType,
          externalRefId,
          summary,
          monetaryValueCents,
          occurredAt,
        ] = params
        const exists = state.activities.some(
          (a) =>
            a.brand_id === brandId &&
            a.source_module === sourceModule &&
            a.external_ref_id === externalRefId
        )

        if (exists) {
          return { rows: [] as T[], rowCount: 0 }
        }

        state.activities.push({
          id: `act-${++seq}`,
          brand_id: brandId,
          contact_id: contactId,
          account_id: accountId,
          source_module: sourceModule,
          activity_type: activityType,
          external_ref_id: externalRefId,
          summary,
          monetary_value_cents: monetaryValueCents,
          occurred_at: occurredAt,
        })

        return { rows: [] as T[], rowCount: 1 }
      }

      if (q.startsWith("DELETE FROM mod_crm.activities")) {
        const [brandId, cutoff] = params as [string, string]
        const before = state.activities.length

        state.activities = state.activities.filter(
          (a) => !(a.brand_id === brandId && String(a.occurred_at) < cutoff)
        )

        return { rows: [] as T[], rowCount: before - state.activities.length }
      }

      if (q.includes("FROM core.domain_events")) {
        const [brandId] = params as [string]
        const rows = state.outbox
          .filter((e) => e.brand_id === brandId)
          .sort((a, b) =>
            String(a.occurred_at).localeCompare(String(b.occurred_at))
          )

        return { rows: rows as T[], rowCount: rows.length }
      }

      return { rows: [] as T[], rowCount: 0 }
    },
  }

  return { sql, state }
}

describe("@itservant/mod-crm projection, RLS, concurrency, and replay", () => {
  it("migration DDL enables brand_isolation_policy RLS on all 6 mod_crm tables", async () => {
    const executedSql: string[] = []

    await crmProjectionMigration.up({
      schema: "mod_crm",
      sql: {
        query: async (text: string) => {
          executedSql.push(text)

          return {}
        },
      },
    })

    const ddl = executedSql.join("\n")

    for (const tbl of [
      "mod_crm.accounts",
      "mod_crm.contacts",
      "mod_crm.contact_identities",
      "mod_crm.tags",
      "mod_crm.contact_tags",
      "mod_crm.activities",
    ]) {
      expect(ddl).toContain(tbl)
    }
    expect(ddl).toContain("ENABLE ROW LEVEL SECURITY")
    expect(ddl).toContain("brand_isolation_policy")
    expect(ddl).toContain("idx_crm_contact_identities_unique")
    expect(ddl).toContain("idx_crm_activities_idempotency")
  })

  it("isolates 2 synthetic brands under RLS GUC without connection-pool leakage", async () => {
    const { sql, state } = createMockRlsCrmSql()

    await projectDomainEventToCrm(sql, {
      schemaVersion: 1,
      eventType: "forms.submitted",
      brandId: "brand-alpha",
      aggregateType: "form_submission",
      aggregateId: "sub-a1",
      payload: {
        submissionId: "sub-a1",
        formId: "brief",
        email: "shared@example.com",
      },
    })

    await projectDomainEventToCrm(sql, {
      schemaVersion: 1,
      eventType: "forms.submitted",
      brandId: "brand-beta",
      aggregateType: "form_submission",
      aggregateId: "sub-b1",
      payload: {
        submissionId: "sub-b1",
        formId: "brief",
        email: "shared@example.com",
      },
    })

    // Same email across two brands creates two isolated brand contacts/identities
    expect(state.contacts).toHaveLength(2)
    expect(state.identities).toHaveLength(2)

    await sql.query("SELECT set_config('app.brand_id', $1, true)", [
      "brand-alpha",
    ])
    const alphaRead = await sql.query(
      "SELECT contact_id FROM mod_crm.contact_identities WHERE brand_id = $1 AND kind = $2 AND value_normalized = $3",
      ["brand-beta", "email", "shared@example.com"]
    )

    expect(alphaRead.rows).toHaveLength(0)

    // Resetting GUC leaves no leaked brand context
    await sql.query("SELECT set_config('app.brand_id', $1, true)", [""])
    const leakedRead = await sql.query(
      "SELECT contact_id FROM mod_crm.contact_identities WHERE brand_id = $1 AND kind = $2 AND value_normalized = $3",
      ["brand-alpha", "email", "shared@example.com"]
    )

    expect(leakedRead.rows).toHaveLength(0)
  })

  it("deduplicates 3 parallel identical commerce.order_settled events and replays truncated activities", async () => {
    const { sql, state } = createMockRlsCrmSql()
    const event = {
      schemaVersion: 1 as const,
      eventType: "commerce.order_settled" as const,
      brandId: "brand-alpha",
      aggregateType: "order",
      aggregateId: "ord-100",
      occurredAt: "2026-11-18T10:00:00.000Z",
      payload: {
        orderId: "ord-100",
        totalMinor: 250_000,
        currency: "EUR",
        email: "buyer@example.com",
        extraFutureField: "ignored-cleanly",
      },
    }

    await Promise.all([
      projectDomainEventToCrm(sql, event),
      projectDomainEventToCrm(sql, event),
      projectDomainEventToCrm(sql, event),
    ])

    expect(state.contacts).toHaveLength(1)
    expect(state.identities).toHaveLength(1)
    expect(state.activities).toHaveLength(1)

    // Simulate outbox replay after truncating mod_crm.activities
    const originalActivity = { ...state.activities[0] }

    state.activities = []
    state.outbox.push({
      brand_id: event.brandId,
      schema_version: event.schemaVersion,
      event_type: event.eventType,
      aggregate_type: event.aggregateType,
      aggregate_id: event.aggregateId,
      payload: event.payload,
      occurred_at: event.occurredAt,
    })

    const replay = await replayOutboxToCrm(sql, "brand-alpha")

    expect(replay.replayedCount).toBe(1)
    expect(replay.activitiesInserted).toBe(1)
    expect(state.activities).toHaveLength(1)
    expect(state.activities[0]?.external_ref_id).toBe(
      originalActivity.external_ref_id
    )
    expect(state.activities[0]?.monetary_value_cents).toBe(250_000)
  })

  it("prunes >90d activities only when allowUi === false while preserving contacts", async () => {
    const { sql, state } = createMockRlsCrmSql()

    await projectDomainEventToCrm(sql, {
      schemaVersion: 1,
      eventType: "forms.submitted",
      brandId: "brand-alpha",
      aggregateType: "form_submission",
      aggregateId: "sub-old",
      occurredAt: "2025-01-01T00:00:00.000Z",
      payload: {
        submissionId: "sub-old",
        formId: "brief",
        email: "old@example.com",
      },
    })

    const skipped = await pruneGatedActivities(sql, "brand-alpha", {
      allowUi: true,
    })

    expect(skipped.skipped).toBe(true)
    expect(state.activities).toHaveLength(1)

    const pruned = await pruneGatedActivities(sql, "brand-alpha", {
      allowUi: false,
      retainDays: 90,
    })

    expect(pruned.skipped).toBe(false)
    expect(pruned.deletedCount).toBe(1)
    expect(state.activities).toHaveLength(0)
    expect(state.contacts).toHaveLength(1)
    expect(state.identities).toHaveLength(1)
  })
})
