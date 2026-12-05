import {
  type BaseDomainEvent,
  buildExternalRef,
  parseDomainEvent,
} from "@itservant/core"

export interface CrmSqlExecutor {
  query: <T = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ) => Promise<{ rows?: T[]; rowCount?: number | null }>
}

export interface CrmProjectionResult {
  handled: boolean
  eventType: string
  contactId: string | null
  accountId: string | null
  activityInserted: boolean
}

type IdentityKind = "email" | "phone" | "vat_id" | "external_ref"

interface NormalizedEventData {
  sourceModule: string
  activityType: string
  externalRefId: string
  summary: string
  monetaryValueCents: number | null
  occurredAt: string
  email?: string
  phone?: string
  fullName?: string
  vatId?: string
  legalName?: string
  vascoPartnerCode?: string
  geoZoneId?: string
  externalRef?: string
}

function asOptionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : undefined
}

function asOptionalInt(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.trunc(value)
    : null
}

function normalizeIdentityValue(kind: IdentityKind, raw: string): string {
  const trimmed = raw.trim()

  if (kind === "email") return trimmed.toLowerCase()
  if (kind === "vat_id") return trimmed.replaceAll(/[\s-]+/g, "").toUpperCase()
  if (kind === "phone") {
    const digits = trimmed.replaceAll(/[^\d+]/g, "")

    return digits.startsWith("00") ? `+${digits.slice(2)}` : digits
  }

  return trimmed
}

function extractEventData(event: BaseDomainEvent): NormalizedEventData | null {
  const p = event.payload
  const parsedOccurredAt = event.occurredAt ? new Date(event.occurredAt) : null
  const occurredDate =
    parsedOccurredAt && !Number.isNaN(parsedOccurredAt.getTime())
      ? parsedOccurredAt
      : new Date()
  const occurredAt = occurredDate.toISOString()

  const email = asOptionalString(p.email ?? p.contactEmail)
  const phone = asOptionalString(p.phone ?? p.contactPhone)
  const fullName = asOptionalString(p.fullName ?? p.contactName)
  const vatId = asOptionalString(p.vatId)
  const legalName = asOptionalString(p.legalName ?? p.companyName)

  switch (event.eventType) {
    case "forms.submitted": {
      const submissionId = asOptionalString(p.submissionId) ?? event.aggregateId
      const formId = asOptionalString(p.formId) ?? "form"

      return {
        sourceModule: "mod-forms",
        activityType: "form_submitted",
        externalRefId: buildExternalRef(
          "mod-forms",
          "submission",
          submissionId
        ),
        summary: `Form submitted (${formId})`,
        monetaryValueCents: null,
        occurredAt,
        email,
        phone,
        fullName,
        vatId,
        legalName,
        externalRef: `forms:${submissionId}`,
      }
    }

    case "reservations.confirmed": {
      const reservationId =
        asOptionalString(p.reservationId) ?? event.aggregateId

      return {
        sourceModule: "mod-reservations",
        activityType: "reservation_confirmed",
        externalRefId: buildExternalRef(
          "mod-reservations",
          "reservation",
          reservationId
        ),
        summary: `Reservation confirmed (${reservationId})`,
        monetaryValueCents: asOptionalInt(p.totalMinor),
        occurredAt,
        email,
        phone,
        fullName,
        vatId,
        legalName,
        externalRef: `reservations:${reservationId}`,
      }
    }

    case "commerce.order_settled": {
      const orderId = asOptionalString(p.orderId) ?? event.aggregateId

      return {
        sourceModule: "mod-commerce",
        activityType: "order_settled",
        externalRefId: buildExternalRef("mod-commerce", "order", orderId),
        summary: `Order settled (${orderId})`,
        monetaryValueCents: asOptionalInt(p.totalMinor),
        occurredAt,
        email,
        phone,
        fullName,
        vatId,
        legalName,
        externalRef: `commerce:${orderId}`,
      }
    }

    case "vasco.partner_synced": {
      const partnerId = asOptionalString(p.partnerId) ?? event.aggregateId

      return {
        sourceModule: "mod-accounting-vasco",
        activityType: "vasco_partner_synced",
        externalRefId: buildExternalRef(
          "mod-accounting-vasco",
          "partner",
          partnerId
        ),
        summary: `Accounting partner synced (${partnerId})`,
        monetaryValueCents: null,
        occurredAt,
        vatId,
        legalName: legalName ?? `Partner ${partnerId}`,
        vascoPartnerCode: partnerId,
        externalRef: `vasco:${partnerId}`,
      }
    }

    case "geo.resolved": {
      const zoneId = asOptionalString(p.zoneId) ?? event.aggregateId

      return {
        sourceModule: "mod-geo",
        activityType: "geo_resolved",
        externalRefId: buildExternalRef(
          "mod-geo",
          "geo_lookup",
          `${event.aggregateId}:${zoneId}`
        ),
        summary: `Delivery zone resolved (${zoneId})`,
        monetaryValueCents: null,
        occurredAt,
        geoZoneId: zoneId,
        email,
        vatId,
        legalName,
        externalRef: `geo:${event.aggregateId}`,
      }
    }

    default:
      return null
  }
}

async function resolveOrCreateAccount(
  sql: CrmSqlExecutor,
  brandId: string,
  data: NormalizedEventData
): Promise<string | null> {
  if (!data.vatId) {
    return null
  }

  const normalizedVat = normalizeIdentityValue("vat_id", data.vatId)
  const legalName = data.legalName ?? normalizedVat

  await sql.query(
    `INSERT INTO mod_crm.accounts (brand_id, legal_name, vat_id, vasco_partner_code, geo_zone_id)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (brand_id, lower(vat_id)) WHERE vat_id IS NOT NULL DO NOTHING`,
    [
      brandId,
      legalName,
      normalizedVat,
      data.vascoPartnerCode ?? null,
      data.geoZoneId ?? null,
    ]
  )

  const existing = await sql.query<{ id: string }>(
    `SELECT id FROM mod_crm.accounts
     WHERE brand_id = $1 AND lower(vat_id) = lower($2)
     LIMIT 1`,
    [brandId, normalizedVat]
  )

  return existing.rows?.[0]?.id ?? null
}

async function resolveOrCreateContact(
  sql: CrmSqlExecutor,
  brandId: string,
  accountId: string | null,
  data: NormalizedEventData
): Promise<string | null> {
  const candidates: { kind: IdentityKind; value: string }[] = []

  if (data.email) {
    candidates.push({
      kind: "email",
      value: normalizeIdentityValue("email", data.email),
    })
  }
  if (data.phone) {
    candidates.push({
      kind: "phone",
      value: normalizeIdentityValue("phone", data.phone),
    })
  }
  if (data.vatId) {
    candidates.push({
      kind: "vat_id",
      value: normalizeIdentityValue("vat_id", data.vatId),
    })
  }
  if (candidates.length === 0 && data.externalRef) {
    candidates.push({
      kind: "external_ref",
      value: normalizeIdentityValue("external_ref", data.externalRef),
    })
  }

  if (candidates.length === 0) {
    return null
  }

  // 1. Check if any candidate identity already exists for this brand
  for (const candidate of candidates) {
    const found = await sql.query<{ contact_id: string }>(
      `SELECT contact_id FROM mod_crm.contact_identities
       WHERE brand_id = $1 AND kind = $2 AND value_normalized = $3
       LIMIT 1`,
      [brandId, candidate.kind, candidate.value]
    )

    if (found.rows?.[0]?.contact_id) {
      return found.rows[0].contact_id
    }
  }

  // 2. Insert contact and bind primary identity atomically-safe
  const primary = candidates[0]!
  const insertedContact = await sql.query<{ id: string }>(
    `INSERT INTO mod_crm.contacts
       (brand_id, account_id, full_name, primary_email, primary_phone, last_interaction_at)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id`,
    [
      brandId,
      accountId,
      data.fullName ?? null,
      data.email ? normalizeIdentityValue("email", data.email) : null,
      data.phone ? normalizeIdentityValue("phone", data.phone) : null,
      data.occurredAt,
    ]
  )

  const newContactId = insertedContact.rows?.[0]?.id

  if (!newContactId) {
    return null
  }

  // Attempt to claim primary identity; if another concurrent worker won, clean up orphan contact & return winner
  const identityInsert = await sql.query<{ contact_id: string }>(
    `INSERT INTO mod_crm.contact_identities
       (brand_id, contact_id, kind, value_normalized, source_module)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (brand_id, kind, value_normalized) DO NOTHING
     RETURNING contact_id`,
    [brandId, newContactId, primary.kind, primary.value, data.sourceModule]
  )

  let resolvedContactId = identityInsert.rows?.[0]?.contact_id

  if (!resolvedContactId) {
    await sql.query(
      `DELETE FROM mod_crm.contacts WHERE brand_id = $1 AND id = $2`,
      [brandId, newContactId]
    )
    const winner = await sql.query<{ contact_id: string }>(
      `SELECT contact_id FROM mod_crm.contact_identities
       WHERE brand_id = $1 AND kind = $2 AND value_normalized = $3
       LIMIT 1`,
      [brandId, primary.kind, primary.value]
    )

    resolvedContactId = winner.rows?.[0]?.contact_id
  }

  if (!resolvedContactId) {
    return null
  }

  // Attach any remaining secondary identities idempotently
  for (const secondary of candidates.slice(1)) {
    await sql.query(
      `INSERT INTO mod_crm.contact_identities
         (brand_id, contact_id, kind, value_normalized, source_module)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (brand_id, kind, value_normalized) DO NOTHING`,
      [
        brandId,
        resolvedContactId,
        secondary.kind,
        secondary.value,
        data.sourceModule,
      ]
    )
  }

  return resolvedContactId
}

export async function projectDomainEventToCrm(
  sql: CrmSqlExecutor,
  rawEvent: unknown
): Promise<CrmProjectionResult> {
  const event = parseDomainEvent(rawEvent)

  if (!event) {
    return {
      handled: false,
      eventType: "invalid",
      contactId: null,
      accountId: null,
      activityInserted: false,
    }
  }

  const data = extractEventData(event)

  if (!data) {
    return {
      handled: false,
      eventType: event.eventType,
      contactId: null,
      accountId: null,
      activityInserted: false,
    }
  }

  const accountId = await resolveOrCreateAccount(sql, event.brandId, data)
  const contactId = await resolveOrCreateContact(
    sql,
    event.brandId,
    accountId,
    data
  )

  const activityResult = await sql.query(
    `INSERT INTO mod_crm.activities
       (brand_id, contact_id, account_id, source_module, activity_type, external_ref_id, summary, monetary_value_cents, occurred_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (brand_id, source_module, external_ref_id) DO NOTHING`,
    [
      event.brandId,
      contactId,
      accountId,
      data.sourceModule,
      data.activityType,
      data.externalRefId,
      data.summary,
      data.monetaryValueCents,
      data.occurredAt,
    ]
  )

  return {
    handled: true,
    eventType: event.eventType,
    contactId,
    accountId,
    activityInserted: (activityResult.rowCount ?? 0) > 0,
  }
}
