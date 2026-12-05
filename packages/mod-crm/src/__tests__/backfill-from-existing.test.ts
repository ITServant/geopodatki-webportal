import { buildExternalRef } from "@itservant/core"
import { describe, expect, it } from "vitest"

import {
  backfillFromExisting,
  type CrmSqlExecutor,
  type ExistingRecordSource,
  projectDomainEventToCrm,
} from "../index.js"

function createInMemoryBackfillSql(): {
  sql: CrmSqlExecutor
  domainEvents: Map<string, { id: string; payload: string }>
  contacts: Map<string, { id: string; brandId: string }>
  activities: Map<string, { id: string; brandId: string }>
} {
  const domainEvents = new Map<string, { id: string; payload: string }>()
  const contacts = new Map<string, { id: string; brandId: string }>()
  const activities = new Map<string, { id: string; brandId: string }>()
  let seq = 0

  const sql: CrmSqlExecutor = {
    query: async <T = Record<string, unknown>>(
      queryText: string,
      params: unknown[] = []
    ) => {
      if (queryText.includes("FROM core.domain_events")) {
        const [brandId, eventType, aggregateId] = params as [
          string,
          string,
          string,
        ]
        const existing = domainEvents.get(
          `${brandId}:${eventType}:${aggregateId}`
        )

        return {
          rows: existing ? ([{ id: existing.id }] as T[]) : ([] as T[]),
          rowCount: existing ? 1 : 0,
        }
      }

      if (queryText.includes("INSERT INTO core.domain_events")) {
        const [brandId, eventType, , aggregateId, payloadJson] = params as [
          string,
          string,
          string,
          string,
          string,
        ]
        seq += 1
        const id = `evt-${seq}`

        domainEvents.set(`${brandId}:${eventType}:${aggregateId}`, {
          id,
          payload: payloadJson,
        })

        return { rows: [{ id }] as T[], rowCount: 1 }
      }

      if (queryText.includes("INSERT INTO mod_crm.contacts")) {
        const [brandId] = params as [string]
        seq += 1
        const id = `cnt-${seq}`

        contacts.set(id, { id, brandId })

        return { rows: [{ id }] as T[], rowCount: 1 }
      }

      if (queryText.includes("INSERT INTO mod_crm.contact_identities")) {
        const [, contactId] = params as [string, string]

        return { rows: [{ contact_id: contactId }] as T[], rowCount: 1 }
      }

      if (queryText.includes("INSERT INTO mod_crm.activities")) {
        const brandId = String(params[0])
        const sourceModule = String(params[3])
        const externalRefId = String(params[5])
        const key = `${brandId}:${sourceModule}:${externalRefId}`

        if (activities.has(key)) {
          return { rows: [] as T[], rowCount: 0 }
        }

        seq += 1
        const id = `act-${seq}`

        activities.set(key, { id, brandId })

        return { rows: [{ id }] as T[], rowCount: 1 }
      }

      return { rows: [] as T[], rowCount: 1 }
    },
  }

  return { sql, domainEvents, contacts, activities }
}

describe("backfillFromExisting", () => {
  it("idempotently backfills legacy records into core.domain_events and mod_crm with zero duplicates on re-run", async () => {
    const { sql, domainEvents, activities } = createInMemoryBackfillSql()
    const legacyRows = [
      {
        eventType: "forms.submitted",
        aggregateType: "submission",
        aggregateId: "sub-legacy-1",
        payload: {
          submissionId: "sub-legacy-1",
          formId: "contact-form",
          stage: "lead",
          email: "ana@example.si",
          fullName: "Ana Novak",
        },
        occurredAt: "2026-10-01T10:00:00.000Z",
      },
      {
        eventType: "forms.submitted",
        aggregateType: "submission",
        aggregateId: "sub-legacy-2",
        payload: {
          submissionId: "sub-legacy-2",
          formId: "contact-form",
          stage: "lead",
          email: "borut@example.si",
          fullName: "Borut Kranjc",
        },
        occurredAt: "2026-10-02T11:00:00.000Z",
      },
    ]

    const source: ExistingRecordSource = {
      sourceId: "legacy_forms",
      listExistingRecords: async (_sql, _brandId, opts) => {
        const offset = opts?.offset ?? 0
        const limit = opts?.limit ?? 200

        return legacyRows.slice(offset, offset + limit)
      },
    }

    const first = await backfillFromExisting(sql, {
      brandId: "brand-alpha",
      sources: [source],
      batchSize: 1,
    })

    expect(first).toEqual({
      brandId: "brand-alpha",
      scanned: 2,
      insertedEvents: 2,
      projectedActivities: 2,
      skippedExisting: 0,
    })
    expect(domainEvents.size).toBe(2)
    expect(activities.size).toBe(2)

    const second = await backfillFromExisting(sql, {
      brandId: "brand-alpha",
      sources: [source],
      batchSize: 1,
    })

    expect(second).toEqual({
      brandId: "brand-alpha",
      scanned: 2,
      insertedEvents: 0,
      projectedActivities: 0,
      skippedExisting: 2,
    })
    expect(domainEvents.size).toBe(2)
    expect(activities.size).toBe(2)

    const expectedRef1 = buildExternalRef(
      "mod-forms",
      "submission",
      "sub-legacy-1"
    )
    expect(activities.has(`brand-alpha:mod-forms:${expectedRef1}`)).toBe(true)

    const liveProjection = await projectDomainEventToCrm(sql, {
      schemaVersion: 1,
      eventType: "forms.submitted",
      brandId: "brand-alpha",
      aggregateType: "submission",
      aggregateId: "sub-legacy-1",
      payload: {
        submissionId: "sub-legacy-1",
        formId: "contact-form",
        stage: "lead",
        email: "ana@example.si",
      },
      occurredAt: "2026-10-01T10:00:00.000Z",
    })

    expect(liveProjection.activityInserted).toBe(false)
    expect(activities.size).toBe(2)
  })
})
