import { z } from "zod"

import { normalizeBrandId } from "../config/loader.js"

export function buildExternalRef(
  sourceModule: string,
  entityType: string,
  rawId: string
): string {
  const mod = sourceModule.trim().toLowerCase()
  const entity = entityType.trim().toLowerCase()
  const id = rawId.trim()

  if (!mod || !entity || !id) {
    throw new Error(
      "buildExternalRef requires non-empty sourceModule, entityType, and rawId"
    )
  }

  return `${mod}:${entity}:${id}`
}

export interface BaseDomainEvent<
  TType extends string = string,
  TPayload extends Record<string, unknown> = Record<string, unknown>,
> {
  schemaVersion: 1
  eventType: TType
  brandId: string
  aggregateType: string
  aggregateId: string
  payload: TPayload
  occurredAt?: string
}

export type FormsSubmittedEvent = BaseDomainEvent<
  "forms.submitted",
  {
    submissionId: string
    formId: string
    stage: string
  }
>

export type GeoResolvedEvent = BaseDomainEvent<
  "geo.resolved",
  {
    zoneId: string
    distanceKm: number
  }
>

export type ReservationsConfirmedEvent = BaseDomainEvent<
  "reservations.confirmed",
  {
    reservationId: string
    assetId: string
  }
>

export type CommerceOrderSettledEvent = BaseDomainEvent<
  "commerce.order_settled",
  {
    orderId: string
    totalMinor: number
    currency: string
  }
>

export type VascoPartnerSyncedEvent = BaseDomainEvent<
  "vasco.partner_synced",
  {
    partnerId: string
    vatId?: string
  }
>

export type CoreDomainEvent =
  | FormsSubmittedEvent
  | GeoResolvedEvent
  | ReservationsConfirmedEvent
  | CommerceOrderSettledEvent
  | VascoPartnerSyncedEvent

const BaseDomainEventSchema = z
  .object({
    schemaVersion: z.literal(1),
    eventType: z.string().min(1),
    brandId: z.string().min(1),
    aggregateType: z.string().min(1),
    aggregateId: z.string().min(1),
    payload: z.record(z.string(), z.unknown()),
    occurredAt: z.string().optional(),
  })
  .passthrough()

export function parseDomainEvent(raw: unknown): BaseDomainEvent | null {
  const parsed = BaseDomainEventSchema.safeParse(raw)

  if (!parsed.success) {
    return null
  }

  return parsed.data as BaseDomainEvent
}

export interface OutboxEventRow {
  brandId: string
  schemaVersion: number
  eventType: string
  aggregateType: string
  aggregateId: string
  payload: Record<string, unknown>
  occurredAt?: Date
}

export interface OutboxTx {
  insert?: (table: unknown) => {
    values: (row: OutboxEventRow) => Promise<unknown>
  }
  query?: (sql: string, params?: unknown[]) => Promise<unknown>
}

export async function recordOutboxEvent(
  tx: OutboxTx,
  event: BaseDomainEvent,
  outboxTable?: unknown
): Promise<OutboxEventRow> {
  const parsedOccurredAt = event.occurredAt
    ? new Date(event.occurredAt)
    : new Date()
  const occurredAt = Number.isNaN(parsedOccurredAt.getTime())
    ? new Date()
    : parsedOccurredAt
  const normalizedBrandId = normalizeBrandId(event.brandId)
  const row: OutboxEventRow = {
    brandId: normalizedBrandId,
    schemaVersion: event.schemaVersion,
    eventType: event.eventType,
    aggregateType: event.aggregateType,
    aggregateId: event.aggregateId,
    payload: event.payload,
    occurredAt,
  }

  if (tx.insert && outboxTable !== undefined) {
    // eslint-disable-next-line unicorn/no-unused-array-method-return -- Drizzle insert builder
    await tx.insert(outboxTable).values(row)

    return row
  }

  if (tx.query) {
    await tx.query(
      `INSERT INTO core.domain_events
        (brand_id, schema_version, event_type, aggregate_type, aggregate_id, payload, occurred_at)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
      [
        row.brandId,
        row.schemaVersion,
        row.eventType,
        row.aggregateType,
        row.aggregateId,
        JSON.stringify(row.payload),
        occurredAt.toISOString(),
      ]
    )

    return row
  }

  throw new Error(
    "recordOutboxEvent requires either tx.insert(outboxTable) or tx.query"
  )
}
