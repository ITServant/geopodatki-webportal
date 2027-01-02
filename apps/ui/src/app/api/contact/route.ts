import { createHash } from "node:crypto"

import { enqueueEmailJob, type MinimalPgQueryClient } from "@itservant/mod-ops"
import { getAppDb, sql } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { getSessionSSR } from "@/lib/auth"
import { getEnvVar } from "@/lib/env-vars"
import { BoundedRateLimiter, getTrustedClientIp } from "@/lib/rate-limit"

const BRAND_ID = "geopodatki"
const contactLimiter = new BoundedRateLimiter(8, 10 * 60 * 1000)

export const CONTACT_CATEGORIES = [
  "splosno",
  "narocilo",
  "b2b_ponudba",
  "podatki_opn",
  "pravno_gdpr",
  "tehnicno",
  "predlog",
  "custom_offer",
] as const

const ContactSchema = z
  .object({
    category: z.enum(CONTACT_CATEGORIES).default("splosno"),
    fullName: z.string().trim().max(160).optional(),
    email: z.string().trim().email().max(200).optional().or(z.literal("")),
    phone: z.string().trim().max(40).optional().nullable(),
    companyName: z.string().trim().max(160).optional().nullable(),
    koId: z.preprocess(
      (v) => (v === "" || v == null ? undefined : Number(v)),
      z.number().int().positive().max(9999).optional()
    ),
    parcelNumber: z.string().trim().max(32).optional().nullable(),
    subject: z.string().trim().min(3).max(200),
    message: z.string().trim().min(10).max(4000),
    sourcePath: z.string().trim().max(200).optional().nullable(),
    consentAccepted: z.literal(true),
    website: z.string().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.category === "predlog") {
      return
    }

    if (!val.fullName || val.fullName.length < 2) {
      ctx.addIssue({
        code: "custom",
        path: ["fullName"],
        message: "Ime in priimek sta obvezna.",
      })
    }
    if (!val.email || !val.email.includes("@")) {
      ctx.addIssue({
        code: "custom",
        path: ["email"],
        message: "Veljaven e-poštni naslov je obvezen.",
      })
    }
  })

export async function POST(req: NextRequest) {
  const clientIp = getTrustedClientIp(req.headers)
  const rate = contactLimiter.check(clientIp)
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Preveč poskusov. Prosimo, poskusite znova čez nekaj minut." },
      { status: 429 }
    )
  }

  let rawBody: unknown
  try {
    rawBody = await req.json()
  } catch {
    return NextResponse.json(
      { error: "Neveljaven format zahteve (JSON)." },
      { status: 400 }
    )
  }

  if (
    typeof rawBody === "object" &&
    rawBody !== null &&
    "website" in rawBody &&
    typeof (rawBody as { website?: unknown }).website === "string" &&
    (rawBody as { website: string }).website.trim().length > 0
  ) {
    return NextResponse.json({ ok: true, id: "accepted" }, { status: 200 })
  }

  const parsed = ContactSchema.safeParse(rawBody)
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Prosimo, preverite obvezna polja obrazca.",
        issues: parsed.error.issues,
      },
      { status: 400 }
    )
  }

  const dbUrl = getEnvVar("DATABASE_URL_APP")
  if (!dbUrl) {
    return NextResponse.json(
      { error: "Podatkovna baza trenutno ni na voljo." },
      { status: 500 }
    )
  }

  let sessionUserId: string | null = null
  try {
    const session = await getSessionSSR(req.headers)
    sessionUserId = session?.user?.id ?? null
  } catch {
    sessionUserId = null
  }

  const hasRealEmail = Boolean(
    parsed.data.email && parsed.data.email.trim().length > 0
  )
  const normalizedEmail = (
    hasRealEmail ? parsed.data.email!.trim() : "predlog@geopodatki.si"
  ).toLowerCase()
  const isSyntheticFeedbackEmail =
    normalizedEmail === "predlog@geopodatki.si" || !hasRealEmail
  const resolvedFullName =
    parsed.data.fullName && parsed.data.fullName.trim().length >= 2
      ? parsed.data.fullName.trim()
      : "Uporabnik (predlog)"
  const ipHash = createHash("sha256")
    .update(clientIp)
    .digest("hex")
    .slice(0, 32)
  const phone = parsed.data.phone?.trim() || null
  const companyName = parsed.data.companyName?.trim() || null
  const parcelNumber = parsed.data.parcelNumber?.trim() || null
  const sourcePath = parsed.data.sourcePath?.trim() || "/kontakt"
  const koId = parsed.data.koId ?? null

  try {
    const db = getAppDb(dbUrl)
    const result = await db.transaction(async (tx) => {
      const inserted = await tx.execute<{ id: string; created_at: string }>(sql`
        INSERT INTO ops.contact_message (
          category,
          status,
          full_name,
          email,
          phone,
          company_name,
          subject,
          message,
          ko_id,
          parcel_number,
          source_path,
          user_id,
          ip_hash
        )
        VALUES (
          ${parsed.data.category},
          'new',
          ${resolvedFullName},
          ${normalizedEmail},
          ${phone},
          ${companyName},
          ${parsed.data.subject},
          ${parsed.data.message},
          ${koId},
          ${parcelNumber},
          ${sourcePath},
          ${sessionUserId},
          ${ipHash}
        )
        RETURNING id, created_at
      `)

      const messageId = inserted.rows[0]?.id

      if (!messageId) {
        throw new Error("Failed to insert ops.contact_message")
      }

      // Best-effort seed of ops.contact_thread + received_on for 2-way cockpit
      await tx.execute(sql`SAVEPOINT contact_thread_seed`)
      try {
        await tx.execute(sql`
          UPDATE ops.contact_message
          SET received_on = 'podpora@geopodatki.si',
              last_message_at = now(),
              unread_count = 1
          WHERE id = ${messageId}::uuid
        `)
        await tx.execute(sql`
          INSERT INTO ops.contact_thread (
            contact_id,
            direction,
            from_email,
            to_email,
            subject,
            body_text
          )
          VALUES (
            ${messageId}::uuid,
            'inbound',
            ${normalizedEmail},
            'podpora@geopodatki.si',
            ${parsed.data.subject},
            ${parsed.data.message}
          )
        `)
        await tx.execute(sql`RELEASE SAVEPOINT contact_thread_seed`)
      } catch {
        await tx.execute(sql`ROLLBACK TO SAVEPOINT contact_thread_seed`)
      }

      const nowDate = new Date()
      const nowIso = nowDate.toISOString()
      const createdAt = inserted.rows[0]?.created_at ?? nowIso

      // Best-effort projection into mod_crm without modifying signed packages/mod-crm
      await tx.execute(sql`SAVEPOINT crm_contact_proj`)
      try {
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
              primary_phone,
              lifecycle_stage,
              consent_audit_id
            )
            VALUES (
              ${BRAND_ID},
              ${parsed.data.fullName},
              ${normalizedEmail},
              ${phone},
              'lead',
              ${nowIso}
            )
            RETURNING id
          `)
          contactId = insertedContact.rows[0]?.id

          if (contactId) {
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
          }
        } else {
          await tx.execute(sql`
            UPDATE mod_crm.contacts
            SET last_interaction_at = now()
            WHERE id = ${contactId}::uuid
          `)
        }

        if (contactId) {
          const summary = JSON.stringify({
            category: parsed.data.category,
            subject: parsed.data.subject,
            companyName,
            parcelRef:
              koId !== null && parcelNumber ? { koId, parcelNumber } : null,
            sourcePath,
          })

          await tx.execute(sql`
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
              ${`contact_${parsed.data.category}`},
              ${`contact:${messageId}`},
              ${summary}
            )
            ON CONFLICT (brand_id, source_module, external_ref_id) DO NOTHING
          `)

          await tx.execute(sql`
            UPDATE ops.contact_message
            SET crm_contact_id = ${contactId}::uuid
            WHERE id = ${messageId}::uuid
          `)
        }

        await tx.execute(sql`RELEASE SAVEPOINT crm_contact_proj`)
      } catch {
        await tx.execute(sql`ROLLBACK TO SAVEPOINT crm_contact_proj`)
      }

      return { id: messageId, createdAt }
    })

    const pgClient = (db as unknown as { $client?: MinimalPgQueryClient })
      .$client
    const notifyTo =
      process.env.SMTP_NOTIFY_TO?.trim() || "podpora@geopodatki.si"
    const topicLabel = parsed.data.subject?.trim() || parsed.data.category
    const preview = parsed.data.message.slice(0, 320)

    const categoryLower = parsed.data.category.toLowerCase()
    const isFeedback = categoryLower.includes("predlog")
    const isPartner = categoryLower.includes("partner")

    const emailJobs: Promise<boolean>[] = []

    // Avoid phantom bounces: when /predlogi omits an email (stored as predlog@geopodatki.si),
    // never enqueue an auto-receipt email to that synthetic placeholder address.
    if (!isSyntheticFeedbackEmail) {
      emailJobs.push(
        enqueueEmailJob(
          pgClient,
          {
            to: normalizedEmail,
            templatePayload: isFeedback
              ? {
                  template: "feedback_suggestion_receipt",
                  senderName: resolvedFullName,
                  subjectKey: parsed.data.subject?.trim() || null,
                  messagePreview: preview,
                }
              : isPartner
                ? {
                    template: "partner_application_receipt",
                    companyName: resolvedFullName,
                    contactEmail: normalizedEmail,
                    isAdminAlert: false,
                  }
                : {
                    template: "contact_user_receipt",
                    senderName: resolvedFullName,
                    senderEmail: normalizedEmail,
                    topic: topicLabel,
                    messagePreview: preview,
                  },
          },
          `contact-confirm:${result.id}`
        )
      )
    }

    emailJobs.push(
      enqueueEmailJob(
        pgClient,
        {
          to: notifyTo,
          ...(!isSyntheticFeedbackEmail && { replyTo: normalizedEmail }),
          templatePayload: isPartner
            ? {
                template: "partner_application_receipt",
                companyName: resolvedFullName,
                contactEmail: normalizedEmail,
                isAdminAlert: true,
              }
            : {
                template: "contact_admin_alert",
                senderName: resolvedFullName,
                senderEmail: normalizedEmail,
                topic: topicLabel,
                messagePreview: preview,
                isAdminAlert: true,
              },
        },
        `contact-admin:${result.id}`
      )
    )

    await Promise.all(emailJobs)

    return NextResponse.json(
      {
        ok: true,
        id: result.id,
        createdAt: result.createdAt,
      },
      { status: 201 }
    )
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? String((error as { code?: unknown }).code)
        : "unknown"
    console.error("Failed to persist contact message", { code })

    return NextResponse.json(
      { error: "Sporočila ni bilo mogoče shraniti. Poskusite znova." },
      { status: 500 }
    )
  }
}
