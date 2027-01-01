import { randomBytes, randomUUID } from "node:crypto"

import {
  renderEmailTemplate,
  resolveResendSenderAddress,
} from "@itservant/mod-ops"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { getOpsSqlExecutor } from "@/lib/ops-db"
import { authErrorResponse, verifySameOrigin } from "@/lib/ops-request"
import {
  getControlPlaneAuth,
  setPendingInviteCapture,
} from "@/lib/passkey-auth"

const UserRoleSchema = z.enum(["admin", "user", "b2b"])

const InviteUserSchema = z.object({
  email: z.string().trim().email().max(200),
  name: z.string().trim().min(1).max(120),
  role: UserRoleSchema,
  companyId: z.string().uuid().nullable().optional(),
})

const PatchUserSchema = z.object({
  userId: z.string().min(1),
  action: z.enum(["change_role", "revoke"]).optional(),
  role: z.enum(["admin", "user", "b2b", "revoked"]).optional(),
})

const ROLE_LABELS_SL: Record<string, string> = {
  admin: "Administrator",
  user: "Uporabnik",
  b2b: "Podjetje / B2B",
  revoked: "Preklican dostop",
}

async function ensureRoleColumn(
  sql: NonNullable<ReturnType<typeof getOpsSqlExecutor>>
) {
  try {
    await sql.query(
      `ALTER TABLE "user" ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'user'`
    )
  } catch {
    // Column already exists or managed by migration
  }
}

async function safeQueryRows(
  sql: NonNullable<ReturnType<typeof getOpsSqlExecutor>>,
  text: string,
  params?: unknown[]
) {
  try {
    return await sql.query(text, params)
  } catch {
    return { rows: [] }
  }
}

export async function GET(req: NextRequest) {
  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
  }

  const sql = getOpsSqlExecutor()
  if (!sql) {
    return NextResponse.json({ users: [], companies: [] })
  }

  await ensureRoleColumn(sql)

  const [usersRes, companiesRes] = await Promise.all([
    safeQueryRows(
      sql,
      `SELECT u.id,
              u.name,
              u.email,
              COALESCE(u.role, 'user') AS role,
              u."createdAt" AS created_at,
              u."emailVerified" AS email_verified,
              COALESCE((
                SELECT COUNT(*)::int
                FROM "passkey" pk
                WHERE pk."userId" = u.id
              ), 0) AS passkey_count,
              c.id AS company_id,
              c.legal_name AS company_name,
              c.tax_number AS company_tax_number
       FROM "user" u
       LEFT JOIN ops.user_company uc
         ON uc.user_id = u.id AND uc.is_default = true
       LEFT JOIN ops.company c
         ON c.id = uc.company_id
       ORDER BY u."createdAt" DESC
       LIMIT 100`
    ),
    safeQueryRows(
      sql,
      `SELECT id, legal_name, tax_number
       FROM ops.company
       ORDER BY legal_name ASC
       LIMIT 100`
    ),
  ])

  return NextResponse.json({
    users: usersRes.rows,
    companies: companiesRes.rows,
  })
}

export async function POST(req: NextRequest) {
  const csrfErr = verifySameOrigin(req)
  if (csrfErr) return csrfErr

  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
  }

  const sql = getOpsSqlExecutor()
  if (!sql) {
    return NextResponse.json(
      { error: "DATABASE_URL_APP ni nastavljen." },
      { status: 503 }
    )
  }

  let rawBody: unknown
  try {
    rawBody = await req.json()
  } catch {
    rawBody = null
  }
  const parsed = InviteUserSchema.safeParse(rawBody)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Vnesite veljaven e-naslov, ime in vlogo uporabnika." },
      { status: 400 }
    )
  }

  await ensureRoleColumn(sql)

  const email = parsed.data.email.toLowerCase()
  const name = parsed.data.name
  const role = parsed.data.role
  const companyId = parsed.data.companyId ?? null

  let userId: string | undefined
  try {
    const existingRes = await sql.query<{ id: string }>(
      `SELECT id FROM "user" WHERE lower(email) = $1 LIMIT 1`,
      [email]
    )
    userId = existingRes.rows[0]?.id

    if (userId) {
      await sql.query(
        `UPDATE "user"
         SET name = $2,
             role = $3,
             "updatedAt" = now()
         WHERE id = $1`,
        [userId, name, role]
      )
    } else {
      userId = randomUUID()
      await sql.query(
        `INSERT INTO "user" (id, name, email, "emailVerified", role, "createdAt", "updatedAt")
         VALUES ($1, $2, $3, false, $4, now(), now())`,
        [userId, name, email, role]
      )
    }
  } catch (err) {
    return NextResponse.json(
      {
        error: `Napaka pri shranjevanju uporabnika: ${err instanceof Error ? err.message : "neznana napaka"}`,
      },
      { status: 500 }
    )
  }

  if (companyId) {
    try {
      await sql.query(
        `UPDATE ops.user_company SET is_default = false WHERE user_id = $1`,
        [userId]
      )
      await sql.query(
        `INSERT INTO ops.user_company (user_id, company_id, is_default)
         VALUES ($1, $2, true)
         ON CONFLICT (user_id, company_id) DO UPDATE SET is_default = true`,
        [userId, companyId]
      )
    } catch {
      // Company link optional if table not yet migrated
    }
  }

  const isProd = process.env.NODE_ENV === "production"
  const adminBaseUrl = (
    process.env.CONTROL_PLANE_URL ??
    process.env.ADMIN_BETTER_AUTH_URL ??
    process.env.BETTER_AUTH_URL ??
    (isProd ? "https://admin.geopodatki.si" : "http://localhost:3003")
  ).replace(/\/$/, "")
  const publicBaseUrl = (
    process.env.APP_PUBLIC_URL ??
    (isProd ? "https://geopodatki.si" : "http://localhost:3199")
  ).replace(/\/$/, "")

  const targetBaseUrl = role === "admin" ? adminBaseUrl : publicBaseUrl
  const callbackURL = role === "admin" ? "/" : "/racun"

  let inviteUrl: string | null = null
  const cpAuth = getControlPlaneAuth()
  if (cpAuth) {
    try {
      setPendingInviteCapture((payload) => {
        if (payload.email.toLowerCase() === email) {
          inviteUrl = payload.url
        }
      })
      const apiWithMagic = cpAuth.api as unknown as {
        signInMagicLink?: (opts: {
          body: { email: string; name?: string; callbackURL?: string }
          headers: Headers
        }) => Promise<unknown>
      }
      if (typeof apiWithMagic.signInMagicLink === "function") {
        await apiWithMagic.signInMagicLink({
          body: { email, name, callbackURL },
          headers: req.headers,
        })
      }
    } catch {
      inviteUrl = null
    } finally {
      setPendingInviteCapture(null)
    }
  }

  if (inviteUrl && role !== "admin") {
    try {
      const parsedInvite = new URL(inviteUrl)
      const parsedTarget = new URL(targetBaseUrl)
      parsedInvite.protocol = parsedTarget.protocol
      parsedInvite.host = parsedTarget.host
      inviteUrl = parsedInvite.href
    } catch {
      // Keep original inviteUrl
    }
  }

  if (!inviteUrl) {
    const token = randomBytes(24).toString("hex")
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
    await sql.query(
      `INSERT INTO "verification" (id, identifier, value, "expiresAt", "createdAt", "updatedAt")
       VALUES ($1, $2, $3, $4, now(), now())`,
      [
        randomUUID(),
        token,
        JSON.stringify({ email, name, pending_role: role }),
        expiresAt.toISOString(),
      ]
    )
    inviteUrl = `${targetBaseUrl}/api/auth/magic-link/verify?token=${encodeURIComponent(token)}&callbackURL=${encodeURIComponent(callbackURL)}`
  } else {
    // Also persist pending_role on the Better Auth verification record
    try {
      await sql.query(
        `UPDATE "verification"
         SET value = $2, "updatedAt" = now()
         WHERE id = (
           SELECT id FROM "verification"
           WHERE value LIKE $1
           ORDER BY "createdAt" DESC
           LIMIT 1
         )`,
        [`%${email}%`, JSON.stringify({ email, name, pending_role: role })]
      )
    } catch {
      // Non-fatal
    }
  }

  let emailSent = false
  const resendKey = process.env.RESEND_API_KEY?.trim()
  if (resendKey && inviteUrl) {
    const from = resolveResendSenderAddress()
    const roleLabel = ROLE_LABELS_SL[role] ?? role
    const rendered = renderEmailTemplate({
      template: "auth_admin_invite",
      name,
      roleLabelSl: roleLabel,
      inviteUrl,
      isAdminPortal: role === "admin",
    })
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from,
          to: [email],
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
        }),
      })
      if (!res.ok) {
        let errText = ""
        try {
          errText = await res.text()
        } catch {
          errText = ""
        }
        console.error("[ops/users] Resend invite non-2xx response:", {
          status: res.status,
          body: errText.slice(0, 300),
        })
      }
      emailSent = res.ok
    } catch (err) {
      console.error("[ops/users] Resend invite failed:", err)
      emailSent = false
    }
  }

  const userRes = await safeQueryRows(
    sql,
    `SELECT u.id, u.name, u.email, COALESCE(u.role, 'user') AS role,
            u."createdAt" AS created_at, u."emailVerified" AS email_verified,
            c.id AS company_id, c.legal_name AS company_name, c.tax_number AS company_tax_number
     FROM "user" u
     LEFT JOIN ops.user_company uc ON uc.user_id = u.id AND uc.is_default = true
     LEFT JOIN ops.company c ON c.id = uc.company_id
     WHERE u.id = $1
     LIMIT 1`,
    [userId]
  )

  const nowDate = new Date()
  const nowIso = nowDate.toISOString()

  return NextResponse.json({
    ok: true,
    user: userRes.rows[0] ?? {
      id: userId,
      name,
      email,
      role,
      created_at: nowIso,
      email_verified: false,
      company_id: null,
      company_name: null,
      company_tax_number: null,
    },
    inviteUrl,
    magicLink: inviteUrl,
    emailSent,
  })
}

export async function PATCH(req: NextRequest) {
  const csrfErr = verifySameOrigin(req)
  if (csrfErr) return csrfErr

  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
  }

  const sql = getOpsSqlExecutor()
  if (!sql) {
    return NextResponse.json(
      { error: "DATABASE_URL_APP ni nastavljen." },
      { status: 503 }
    )
  }

  let rawPatchBody: unknown
  try {
    rawPatchBody = await req.json()
  } catch {
    rawPatchBody = null
  }
  const parsed = PatchUserSchema.safeParse(rawPatchBody)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Neveljavni podatki za posodobitev uporabnika." },
      { status: 400 }
    )
  }

  await ensureRoleColumn(sql)

  const { userId, action, role } = parsed.data
  const nextRole = action === "revoke" ? "revoked" : role
  if (!nextRole) {
    return NextResponse.json(
      { error: "Podajte novo vlogo ali dejanje preklica." },
      { status: 400 }
    )
  }

  await sql.query(
    `UPDATE "user" SET role = $2, "updatedAt" = now() WHERE id = $1`,
    [userId, nextRole]
  )

  if (nextRole === "revoked") {
    try {
      await sql.query(`DELETE FROM "session" WHERE "userId" = $1`, [userId])
    } catch {
      // Session cleanup best-effort
    }
  }

  return NextResponse.json({ ok: true, userId, role: nextRole })
}

export async function DELETE(req: NextRequest) {
  const csrfErr = verifySameOrigin(req)
  if (csrfErr) return csrfErr

  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
  }

  const sql = getOpsSqlExecutor()
  if (!sql) {
    return NextResponse.json(
      { error: "DATABASE_URL_APP ni nastavljen." },
      { status: 503 }
    )
  }

  let userId = req.nextUrl.searchParams.get("userId")?.trim() ?? ""
  if (!userId) {
    try {
      const rawBody = (await req.json()) as { userId?: string }
      userId = rawBody.userId?.trim() ?? ""
    } catch {
      userId = ""
    }
  }

  if (!userId) {
    return NextResponse.json(
      { error: "Podajte ID uporabnika za izbris." },
      { status: 400 }
    )
  }

  const targetRes = await sql.query<{ id: string; email: string }>(
    `SELECT id, email FROM "user" WHERE id = $1 LIMIT 1`,
    [userId]
  )
  const targetUser = targetRes.rows[0]
  if (!targetUser) {
    return NextResponse.json({ error: "Uporabnik ni najden." }, { status: 404 })
  }

  if (
    auth.actor &&
    targetUser.email.toLowerCase() === auth.actor.toLowerCase()
  ) {
    return NextResponse.json(
      { error: "Lastnega aktivnega skrbniškega računa ni mogoče izbrisati." },
      { status: 409 }
    )
  }

  // Safety guard 1: Block deletion if user has an active/trialing live subscription
  const activeSubRes = await sql.query<{
    id: string
    sku: string
    status: string
  }>(
    `SELECT id, sku, status
     FROM ops.subscription
     WHERE user_id = $1
       AND status IN ('active', 'trialing')
       AND COALESCE(is_test_mode, false) = false
     LIMIT 1`,
    [userId]
  )
  if (activeSubRes.rows[0]) {
    const activeSub = activeSubRes.rows[0]

    return NextResponse.json(
      {
        error: `Uporabnika ni mogoče izbrisati, ker ima aktivno produkcijsko naročnino (${activeSub.sku}, stanje: ${activeSub.status}). Najprej jo prekličite v zavihku Naročnine.`,
        code: "ACTIVE_SUBSCRIPTION_EXISTS",
        subscriptionId: activeSub.id,
      },
      { status: 409 }
    )
  }

  // Safety guard 2: Block deletion if user is the sole owner of a company with other active/invited members
  const soleOwnerRes = await sql.query<{
    company_id: string
    legal_name: string
    other_members: number
  }>(
    `SELECT cm.company_id,
            c.legal_name,
            (
              SELECT COUNT(*)::int
              FROM ops.company_member cm2
              WHERE cm2.company_id = cm.company_id
                AND cm2.user_id IS DISTINCT FROM $1
                AND cm2.status IN ('active', 'invited')
            ) AS other_members
     FROM ops.company_member cm
     JOIN ops.company c ON c.id = cm.company_id
     WHERE cm.user_id = $1
       AND cm.role = 'owner'
       AND cm.status = 'active'`,
    [userId]
  )
  const blockingOrgs = soleOwnerRes.rows.filter(
    (o) => Number(o.other_members) > 0
  )
  if (blockingOrgs.length > 0) {
    return NextResponse.json(
      {
        error: `Uporabnik je edini lastnik podjetja z drugimi člani (${blockingOrgs.map((o) => o.legal_name).join(", ")}). Pred izbrisom prenesite lastništvo ali odstranite druge člane.`,
        code: "SOLE_OWNER_TRANSFER_REQUIRED",
        ownedCompanies: blockingOrgs,
      },
      { status: 409 }
    )
  }

  // Transactional GDPR erasure preserving 10-year tax/accounting rows (ops.order_ext & ops.accounting_outbox)
  await sql.query("BEGIN")
  try {
    // 1. Revoke all active API keys immediately
    await sql.query(
      `UPDATE ops.api_key
       SET revoked_at = now()
       WHERE user_id = $1 AND revoked_at IS NULL`,
      [userId]
    )

    // 2. Clean saved parcels, partner brand, company memberships & links
    await sql.query(`DELETE FROM ops.saved_parcel WHERE user_id = $1`, [userId])
    await sql.query(`DELETE FROM ops.partner_brand WHERE user_id = $1`, [
      userId,
    ])
    await sql.query(`DELETE FROM ops.company_member WHERE user_id = $1`, [
      userId,
    ])
    await sql.query(`DELETE FROM ops.user_company WHERE user_id = $1`, [userId])

    // 3. Pseudonymize PII on ops.order_ext while preserving financial rows & ops.accounting_outbox
    await sql.query(
      `UPDATE ops.order_ext
       SET user_id = NULL,
           subscription_status = CASE
             WHEN stripe_subscription_id IS NOT NULL THEN 'canceled'
             ELSE subscription_status
           END,
           cancel_at_period_end = true,
           acquisition = (COALESCE(acquisition, '{}'::jsonb) - 'buyerEmail' - 'phone' - 'companyName' - 'taxNumber' - 'taxId' - 'ip')
             || jsonb_build_object('gdprErasedAt', now()::text)
       WHERE user_id = $1`,
      [userId]
    )

    // 4. Delete Better Auth session/account/passkey and user record
    await sql.query(`DELETE FROM "session" WHERE "userId" = $1`, [userId])
    await sql.query(`DELETE FROM "account" WHERE "userId" = $1`, [userId])
    await sql.query(`DELETE FROM "passkey" WHERE "userId" = $1`, [userId])
    await sql.query(`DELETE FROM "user" WHERE id = $1`, [userId])

    await sql.query("COMMIT")
  } catch (err) {
    try {
      await sql.query("ROLLBACK")
    } catch {
      // Ignore rollback errors
    }

    return NextResponse.json(
      {
        error: `Izbris uporabnika ni uspel: ${err instanceof Error ? err.message : "neznana napaka"}`,
      },
      { status: 500 }
    )
  }

  return NextResponse.json({
    ok: true,
    deletedUserId: userId,
    gdprAnonymized: true,
  })
}
