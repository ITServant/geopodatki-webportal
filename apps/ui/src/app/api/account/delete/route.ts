import { enqueueEmailJob, type MinimalPgQueryClient } from "@itservant/mod-ops"
import { getAppDb, sql } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { getSessionSSR } from "@/lib/auth"
import { deleteObjectKey } from "@/lib/s3-storage"

const DeleteAccountSchema = z.object({
  confirmText: z.string(),
  soleOwnerAction: z.enum(["transfer_first", "archive_and_cancel"]).optional(),
})

export async function POST(req: NextRequest) {
  let session: Awaited<ReturnType<typeof getSessionSSR>>
  try {
    session = await getSessionSSR(req.headers)
  } catch {
    session = null
  }
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Potrebna je prijava." }, { status: 401 })
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json(
      { error: "Neveljaven JSON zahtevek." },
      { status: 400 }
    )
  }

  const parsed = DeleteAccountSchema.safeParse(body)
  if (
    !parsed.success ||
    parsed.data.confirmText.trim() !== "IZBRIŠI MOJ RAČUN"
  ) {
    return NextResponse.json(
      {
        error:
          'Za trajni izbris računa morate vpisati natančno potrditev "IZBRIŠI MOJ RAČUN".',
      },
      { status: 400 }
    )
  }

  const conn = process.env.DATABASE_URL_APP?.trim()
  if (!conn) {
    return NextResponse.json(
      { error: "Podatkovna baza trenutno ni na voljo." },
      { status: 503 }
    )
  }

  const userId = session.user.id
  const db = getAppDb(conn)
  const stripeSecret = process.env.STRIPE_SECRET_KEY?.trim()

  try {
    let logoKeyToDelete: string | null = null
    let activeStripeSubs: string[] = []
    let soleOwnerConflict:
      | {
          companyId: string
          legalName: string
          otherMembers: number
        }[]
      | null = null

    await db.transaction(async (tx) => {
      // Sole-owner check (Sprint C D1): prompt transfer first unless user explicitly opts to archive & cancel.
      const ownedOrgsRes = await tx.execute<{
        company_id: string
        legal_name: string
        other_members: number
      }>(sql`
        SELECT cm.company_id,
               c.legal_name,
               (
                 SELECT COUNT(*)::int
                 FROM ops.company_member cm2
                 WHERE cm2.company_id = cm.company_id
                   AND cm2.user_id IS DISTINCT FROM ${userId}
                   AND cm2.status IN ('active', 'invited')
               ) AS other_members
        FROM ops.company_member cm
        JOIN ops.company c ON c.id = cm.company_id
        WHERE cm.user_id = ${userId}
          AND cm.role = 'owner'
          AND cm.status = 'active'
      `)
      const ownedOrgs = ownedOrgsRes?.rows ?? []

      if (
        ownedOrgs.length > 0 &&
        parsed.data.soleOwnerAction !== "archive_and_cancel"
      ) {
        const hasOtherMembers = ownedOrgs.some(
          (org) => Number(org.other_members) > 0
        )
        if (hasOtherMembers) {
          soleOwnerConflict = ownedOrgs.map((o) => ({
            companyId: o.company_id,
            legalName: o.legal_name,
            otherMembers: Number(o.other_members),
          }))

          return
        }
      }

      if (
        ownedOrgs.length > 0 &&
        parsed.data.soleOwnerAction === "archive_and_cancel"
      ) {
        for (const org of ownedOrgs) {
          await tx.execute(sql`
            UPDATE ops.company
            SET status = 'stale'
            WHERE id = ${org.company_id}
          `)
          await tx.execute(sql`
            UPDATE ops.subscription
            SET cancel_at_period_end = true,
                updated_at = now()
            WHERE billing_company_id = ${org.company_id}
              AND status IN ('active', 'trialing', 'past_due')
          `)
          await tx.execute(sql`
            INSERT INTO ops.company_audit_log (
              company_id, actor_user_id, action, target_ref, metadata
            ) VALUES (
              ${org.company_id},
              ${userId},
              'company.archive_on_owner_delete',
              ${userId},
              '{"cancelAtPeriodEnd": true}'::jsonb
            )
          `)
        }
      }
      const subsRes = await tx.execute<{ stripe_subscription_id: string }>(sql`
        SELECT stripe_subscription_id
        FROM ops.order_ext
        WHERE user_id = ${userId}
          AND stripe_subscription_id IS NOT NULL
          AND COALESCE(subscription_status, 'active') IN ('active', 'trialing', 'past_due')
      `)
      activeStripeSubs = subsRes.rows
        .map((r) => r.stripe_subscription_id)
        .filter(Boolean)

      if (stripeSecret) {
        for (const subId of activeStripeSubs) {
          await fetch(
            `https://api.stripe.com/v1/subscriptions/${encodeURIComponent(subId)}`,
            {
              method: "DELETE",
              headers: { authorization: `Bearer ${stripeSecret}` },
              signal: AbortSignal.timeout(8000),
            }
          )
        }
      }

      // 2. Revoke all active API keys immediately
      await tx.execute(sql`
        UPDATE ops.api_key
        SET revoked_at = now()
        WHERE user_id = ${userId} AND revoked_at IS NULL
      `)

      // 3. Delete saved parcels and partner brand (capture S3 key for deletion)
      await tx.execute(sql`
        DELETE FROM ops.saved_parcel
        WHERE user_id = ${userId}
      `)

      const brandDel = await tx.execute<{ logo_s3_key: string | null }>(sql`
        DELETE FROM ops.partner_brand
        WHERE user_id = ${userId}
        RETURNING logo_s3_key
      `)
      logoKeyToDelete = brandDel.rows[0]?.logo_s3_key ?? null

      // 4. Pseudonymize PII in ops.order_ext while preserving financial amounts & price_version_id (10y retention)
      await tx.execute(sql`
        UPDATE ops.order_ext
        SET user_id = NULL,
            subscription_status = CASE
              WHEN stripe_subscription_id IS NOT NULL THEN 'canceled'
              ELSE subscription_status
            END,
            cancel_at_period_end = true,
            acquisition = (acquisition - 'buyerEmail' - 'phone' - 'companyName' - 'taxNumber' - 'taxId' - 'ip')
              || jsonb_build_object('gdprErasedAt', now()::text)
        WHERE user_id = ${userId}
      `)

      // 5. Delete Better Auth user (cascades to session, account, passkey; leaves ops.command_event immutable)
      await tx.execute(sql`
        DELETE FROM "user"
        WHERE id = ${userId}
      `)
    })

    if (soleOwnerConflict) {
      return NextResponse.json(
        {
          error:
            "Ste edini lastnik podjetja z drugimi člani. Pred izbrisom računa prenesite lastništvo ali izberite arhiviranje podjetja in preklic naročnine ob koncu obdobja.",
          code: "SOLE_OWNER_TRANSFER_REQUIRED",
          ownedCompanies: soleOwnerConflict,
        },
        { status: 409 }
      )
    }

    if (logoKeyToDelete) {
      await deleteObjectKey(logoKeyToDelete)
    }

    const userEmail = session.user.email?.trim()
    if (userEmail) {
      const now = new Date()
      const deletedAtSl = `${String(now.getDate())}. ${String(now.getMonth() + 1)}. ${String(now.getFullYear())}`
      const pgClient = (db as unknown as { $client?: MinimalPgQueryClient })
        .$client
      await enqueueEmailJob(
        pgClient,
        {
          to: userEmail,
          templatePayload: {
            template: "account_deleted_gdpr",
            email: userEmail,
            deletedAtSl,
          },
        },
        `gdpr-delete:${userId}`
      )
    }

    const res = NextResponse.json({
      ok: true,
      erasedUserId: userId,
      canceledSubscriptions: activeStripeSubs.length,
    })
    res.cookies.set("gp_account_email", "", {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    })

    return res
  } catch (error) {
    console.error("GDPR account erasure failed", error)

    return NextResponse.json(
      { error: "Izbris računa ni uspel. Kontaktirajte podpora@geopodatki.si." },
      { status: 500 }
    )
  }
}
