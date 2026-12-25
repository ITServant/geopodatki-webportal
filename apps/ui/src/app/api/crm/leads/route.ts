import { validateVatFormat } from "@itservant/mod-crm"
import { getAppDb, sql } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { getEnvVar } from "@/lib/env-vars"
import { getTrustedClientIp } from "@/lib/rate-limit"

const BRAND_ID = "geopodatki"
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000
const RATE_LIMIT_MAX_REQUESTS = 10
const MAX_LEAD_BUCKETS = 5000

const ipRequests = new Map<string, number[]>()

const LeadCaptureSchema = z
  .object({
    name: z.string().trim().min(1).max(160).optional(),
    email: z.string().trim().email(),
    track: z
      .enum(["owner_waitlist", "pro_partner_waitlist", "partner_lead"])
      .default("owner_waitlist"),
    providerType: z
      .enum(["geodet", "arhitekt", "projektant", "odvetnik"])
      .optional(),
    leadHook: z.string().trim().max(64).optional(),
    koId: z.number().int().positive().optional(),
    parcelNumber: z.string().trim().max(32).optional(),
    consentAccepted: z.literal(true),
    vatCountry: z.string().trim().length(2).optional(),
    vatId: z.string().trim().max(32).optional(),
    source: z.string().trim().max(64).optional(),
    website: z.string().max(0).optional(),
  })
  .superRefine((data, ctx) => {
    const isGz1cAlert = data.leadHook === "gz1c_decree_alert"
    if (!isGz1cAlert && (!data.name || data.name.length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["name"],
        message: "Ime in priimek sta obvezna.",
      })
    }
  })

function isRateLimited(ip: string): boolean {
  const now = Date.now()
  const windowStart = now - RATE_LIMIT_WINDOW_MS
  const recent = (ipRequests.get(ip) ?? []).filter((ts) => ts > windowStart)

  if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
    ipRequests.set(ip, recent)

    return true
  }

  recent.push(now)
  if (!ipRequests.has(ip) && ipRequests.size >= MAX_LEAD_BUCKETS) {
    const oldestIp = ipRequests.keys().next().value
    if (oldestIp !== undefined) ipRequests.delete(oldestIp)
  }
  ipRequests.set(ip, recent)

  return false
}

function getClientIp(req: NextRequest): string {
  return getTrustedClientIp(req.headers)
}

/**
 * First-party CRM lead-capture endpoint wired to `@repo/db` (`DATABASE_URL_APP`)
 * and `@itservant/mod-crm` (`mod_crm.contacts`, `mod_crm.contact_identities`, `mod_crm.activities`).
 */
export async function POST(req: NextRequest) {
  const clientIp = getClientIp(req)
  if (isRateLimited(clientIp)) {
    return NextResponse.json(
      { error: "Too many requests. Please try again later." },
      { status: 429 }
    )
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 })
  }

  const parsed = LeadCaptureSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    )
  }

  const dbUrl = getEnvVar("DATABASE_URL_APP")
  if (!dbUrl) {
    return NextResponse.json(
      { error: "Database configuration missing" },
      { status: 500 }
    )
  }

  const normalizedEmail = parsed.data.email.toLowerCase()
  const resolvedName =
    parsed.data.name && parsed.data.name.length > 0
      ? parsed.data.name
      : "Naročnik GZ-1C"
  const nowDate = new Date()
  const consentTimestamp = nowDate.toISOString()
  const {
    vatCountry,
    vatId,
    track,
    providerType,
    leadHook,
    koId,
    parcelNumber,
  } = parsed.data
  const vatFormatValid =
    vatId && vatCountry ? validateVatFormat(vatCountry, vatId) : null
  const externalRefId = `${normalizedEmail}:${track}:${leadHook ?? "default"}`
  const summary = JSON.stringify({
    track,
    providerType: providerType ?? null,
    leadHook: leadHook ?? null,
    parcelRef:
      koId !== undefined && parcelNumber ? { koId, parcelNumber } : null,
    source: parsed.data.source ?? `phase0_5_${track}`,
    consentAccepted: true,
    consentTimestamp,
    vatCountry: vatCountry ?? null,
    vatId: vatId ?? null,
    vatFormatValid,
  })

  try {
    const db = getAppDb(dbUrl)
    await db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT set_config('app.brand_id', ${BRAND_ID}, true)`
      )

      const existingIdentity = await tx.execute<{ contact_id: string }>(sql`
        SELECT contact_id
        FROM mod_crm.contact_identities
        WHERE brand_id = ${BRAND_ID}
          AND kind = 'email'
          AND value_normalized = ${normalizedEmail}
        LIMIT 1
      `)

      let contactId = existingIdentity.rows[0]?.contact_id

      if (!contactId) {
        const insertedContact = await tx.execute<{ id: string }>(sql`
          INSERT INTO mod_crm.contacts (
            brand_id,
            full_name,
            primary_email,
            lifecycle_stage,
            consent_audit_id
          )
          VALUES (
            ${BRAND_ID},
            ${resolvedName},
            ${normalizedEmail},
            'lead',
            ${consentTimestamp}
          )
          RETURNING id
        `)
        contactId = insertedContact.rows[0]?.id

        if (!contactId) {
          throw new Error("Failed to insert CRM contact")
        }

        await tx.execute(sql`
          INSERT INTO mod_crm.contact_identities (
            brand_id,
            contact_id,
            kind,
            value_normalized,
            source_module
          )
          VALUES (
            ${BRAND_ID},
            ${contactId}::uuid,
            'email',
            ${normalizedEmail},
            'mod-forms'
          )
          ON CONFLICT (brand_id, kind, value_normalized) DO NOTHING
        `)
      } else {
        await tx.execute(sql`
          UPDATE mod_crm.contacts
          SET last_interaction_at = now()
          WHERE id = ${contactId}::uuid
        `)
      }

      if (leadHook === "gz1c_decree_alert") {
        const tagInsert = await tx.execute<{ id: string }>(sql`
          INSERT INTO mod_crm.tags (brand_id, name)
          VALUES (${BRAND_ID}, 'GZ-1C Obvestila')
          ON CONFLICT (brand_id, name) DO UPDATE
            SET name = EXCLUDED.name
          RETURNING id
        `)
        const tagId = tagInsert.rows[0]?.id
        if (tagId) {
          await tx.execute(sql`
            INSERT INTO mod_crm.contact_tags (brand_id, contact_id, tag_id)
            VALUES (${BRAND_ID}, ${contactId}::uuid, ${tagId}::uuid)
            ON CONFLICT (brand_id, contact_id, tag_id) DO NOTHING
          `)
        }
      }

      const activityInsert = await tx.execute<{ id: string }>(sql`
        INSERT INTO mod_crm.activities (
          brand_id,
          contact_id,
          source_module,
          activity_type,
          external_ref_id,
          summary
        )
        VALUES (
          ${BRAND_ID},
          ${contactId}::uuid,
          'mod-forms',
          ${track},
          ${externalRefId},
          ${summary}
        )
        ON CONFLICT (brand_id, source_module, external_ref_id) DO NOTHING
        RETURNING id
      `)

      const isNew = Boolean(activityInsert.rows[0]?.id)

      return { contactId, isNew }
    })

    return NextResponse.json(
      {
        ok: true,
        lead: {
          name: resolvedName,
          email: normalizedEmail,
          track,
          consentAccepted: true,
          consentTimestamp,
          vatCountry: vatCountry ?? null,
          vatId: vatId ?? null,
          vatFormatValid,
          source: parsed.data.source ?? `phase0_5_${track}`,
        },
      },
      { status: 201 }
    )
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? String((error as { code?: unknown }).code)
        : "unknown"
    console.error("Failed to persist CRM waitlist lead", { code })

    return NextResponse.json(
      { error: "Failed to persist lead" },
      { status: 500 }
    )
  }
}
