import { createHash, randomBytes } from "node:crypto"

import {
  enqueueEmailJob,
  ENTITLEMENT_MATRIX,
  runInPaymentTransaction,
  type EntitlementTier,
  type MinimalPgQueryClient,
  type PaymentPoolLike,
} from "@itservant/mod-ops"
import { getAppDb } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"

import { getSessionSSR } from "@/lib/auth"

interface DrizzleSessionClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

const B2B_SUBSCRIPTION_SKUS = [
  "b2b_pro_monthly",
  "b2b_pro_plus_monthly",
  "b2b_studio_monthly",
  "b2b_pro_annual",
  "b2b_pro_plus_annual",
  "b2b_studio_annual",
  "b2b_pro_prepaid_6m",
] as const

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

type CompanyMemberRole = "owner" | "admin" | "moderator" | "member"

const ASSIGNABLE_ROLES = new Set<CompanyMemberRole>([
  "admin",
  "moderator",
  "member",
])

interface MembershipRow {
  id: string
  company_id: string
  user_id?: string | null
  legal_name?: string
  role: CompanyMemberRole | "manager"
}

function normalizeRole(role: string): CompanyMemberRole {
  if (role === "owner") return "owner"
  if (role === "admin" || role === "manager") return "admin"
  if (role === "moderator") return "moderator"

  return "member"
}

async function loadClient() {
  const conn = process.env.DATABASE_URL_APP?.trim()
  if (!conn) return null
  const db = getAppDb(conn) as unknown as {
    $client?: DrizzleSessionClient
    session?: { client?: DrizzleSessionClient }
  }
  const client = db.$client ?? db.session?.client

  return client ?? null
}

async function loadActiveMemberships(
  client: DrizzleSessionClient,
  userId: string
): Promise<MembershipRow[]> {
  const res = await client.query(
    `SELECT cm.id, cm.company_id, cm.role, c.legal_name
     FROM ops.company_member cm
     JOIN ops.company c ON c.id = cm.company_id
     WHERE cm.user_id = $1 AND cm.status = 'active'
     ORDER BY (cm.role = 'owner') DESC, cm.accepted_at ASC`,
    [userId]
  )

  return res.rows as MembershipRow[]
}

async function resolveCompanyTier(
  client: DrizzleSessionClient,
  companyId: string
): Promise<EntitlementTier | null> {
  const res = await client.query(
    `SELECT pv.sku
     FROM ops.order_ext o
     JOIN pricing.price_version pv ON pv.id = o.price_version_id
     WHERE o.company_id = $1
       AND o.payment_state = 'paid'
       AND pv.sku = ANY($2::text[])
       AND o.created_at >= now() - interval '366 days'
     ORDER BY o.created_at DESC
     LIMIT 1`,
    [companyId, [...B2B_SUBSCRIPTION_SKUS]]
  )
  const sku = (res.rows[0] as undefined | { sku: string })?.sku
  if (!sku) return null
  if (sku.startsWith("b2b_studio")) return "studio"
  if (sku.startsWith("b2b_pro_plus")) return "pro_plus"

  return "pro"
}

export async function GET(req: NextRequest) {
  let session: Awaited<ReturnType<typeof getSessionSSR>>
  try {
    session = await getSessionSSR(req.headers)
  } catch {
    session = null
  }
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Prijava je obvezna." }, { status: 401 })
  }
  const client = await loadClient()
  if (!client) {
    return NextResponse.json({ error: "Baza ni dosegljiva." }, { status: 503 })
  }

  const memberships = await loadActiveMemberships(client, session.user.id)
  const companies: {
    companyId: string
    legalName: string
    role: string
    seatsLimit: number
    seatsUsed: number
    members: {
      id: string
      email: string
      role: string
      status: string
      invitedAt: string | null
    }[]
  }[] = []

  for (const m of memberships) {
    const tier = await resolveCompanyTier(client, m.company_id)
    const seatsLimit = tier ? ENTITLEMENT_MATRIX[tier].seats : 1
    const membersRes = await client.query(
      `SELECT id, invited_email, role, status, invited_at
       FROM ops.company_member
       WHERE company_id = $1
       ORDER BY (status = 'active') DESC, invited_at ASC`,
      [m.company_id]
    )
    const members = (
      membersRes.rows as {
        id: string
        invited_email: string
        role: string
        status: string
        invited_at: string | null
      }[]
    ).map((r) => ({
      id: r.id,
      email: r.invited_email,
      role: r.role,
      status: r.status,
      invitedAt: r.invited_at,
    }))
    companies.push({
      companyId: m.company_id,
      legalName: m.legal_name ?? "",
      role: m.role,
      seatsLimit,
      seatsUsed: members.filter(
        (mm) => mm.status === "active" || mm.status === "invited"
      ).length,
      members,
    })
  }

  return NextResponse.json({ companies })
}

export async function POST(req: NextRequest) {
  let session: Awaited<ReturnType<typeof getSessionSSR>>
  try {
    session = await getSessionSSR(req.headers)
  } catch {
    session = null
  }
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Prijava je obvezna." }, { status: 401 })
  }
  let body: unknown
  try {
    body = await req.json()
  } catch {
    body = null
  }
  const payload = (body ?? null) as null | {
    companyId?: unknown
    email?: unknown
    role?: unknown
  }
  const companyId =
    typeof payload?.companyId === "string" ? payload.companyId : ""
  const email =
    typeof payload?.email === "string" ? payload.email.trim().toLowerCase() : ""
  if (!companyId || !EMAIL_RE.test(email)) {
    return NextResponse.json(
      { error: "Vnesite veljaven e-poštni naslov." },
      { status: 400 }
    )
  }
  const requestedRole =
    typeof payload?.role === "string"
      ? payload.role === "manager"
        ? "admin"
        : payload.role
      : "member"
  const role: CompanyMemberRole = ASSIGNABLE_ROLES.has(
    requestedRole as CompanyMemberRole
  )
    ? (requestedRole as CompanyMemberRole)
    : "member"
  const client = await loadClient()
  if (!client) {
    return NextResponse.json({ error: "Baza ni dosegljiva." }, { status: 503 })
  }

  try {
    const result = await runInPaymentTransaction(
      client as unknown as PaymentPoolLike,
      async (tx) => {
        const callerRes = await tx.query<MembershipRow>(
          `SELECT id, company_id, role
           FROM ops.company_member
           WHERE company_id = $1 AND user_id = $2 AND status = 'active'
           LIMIT 1`,
          [companyId, session.user!.id]
        )
        const caller = callerRes.rows[0]
        const callerRole = caller ? normalizeRole(caller.role) : null
        if (!caller || (callerRole !== "owner" && callerRole !== "admin")) {
          return { error: "FORBIDDEN" }
        }

        const companyRes = await tx.query<{ id: string; legal_name: string }>(
          `SELECT id, legal_name FROM ops.company WHERE id = $1 FOR UPDATE`,
          [companyId]
        )
        const companyName = companyRes.rows[0]?.legal_name?.trim() || "Podjetje"
        const tier = await resolveCompanyTier(tx, companyId)
        const seatsLimit = tier ? ENTITLEMENT_MATRIX[tier].seats : 1
        const countRes = await tx.query<{ n: number }>(
          `SELECT COUNT(*)::int AS n
           FROM ops.company_member
           WHERE company_id = $1 AND status IN ('active', 'invited')`,
          [companyId]
        )
        const seatsUsed = Number(countRes.rows[0]?.n ?? 0)
        if (seatsUsed >= seatsLimit) {
          return { error: "SEAT_LIMIT", seatsLimit }
        }

        const rawInviteToken = randomBytes(24).toString("hex")
        const inviteTokenHash = createHash("sha256")
          .update(rawInviteToken)
          .digest("hex")

        await tx.query(
          `INSERT INTO ops.company_member (
             company_id, user_id, invited_email, role, status,
             invited_by, invited_at, invite_token_hash
           )
           SELECT $1, NULL, $2, $3, 'invited', $4, now(), $5
           ON CONFLICT (company_id, invited_email) DO UPDATE
             SET status = 'invited',
                 role = EXCLUDED.role,
                 invited_by = EXCLUDED.invited_by,
                 invited_at = now(),
                 invite_token_hash = EXCLUDED.invite_token_hash,
                 revoked_at = NULL,
                 accepted_at = NULL`,
          [companyId, email, role, session.user!.id, inviteTokenHash]
        )
        await tx.query(
          `INSERT INTO ops.company_audit_log (
             company_id, actor_user_id, action, target_ref, metadata
           ) VALUES ($1, $2, 'team.invite', $3, $4::jsonb)`,
          [
            companyId,
            session.user!.id,
            email,
            JSON.stringify({ role, seatsUsed: seatsUsed + 1, seatsLimit }),
          ]
        )

        return {
          error: null,
          seatsLimit,
          seatsUsed: seatsUsed + 1,
          companyName,
          rawInviteToken,
          inviteTokenHash,
        }
      }
    )

    if (result.error === "FORBIDDEN") {
      return NextResponse.json(
        { error: "Povabilo lahko pošiljajo le lastnik in skrbniki podjetja." },
        { status: 403 }
      )
    }
    if (result.error === "SEAT_LIMIT") {
      return NextResponse.json(
        {
          error: `Doseženo je največje število sedežev paketa (${String(result.seatsLimit ?? 1)}). Povečajte paket ali odstranite člana.`,
        },
        { status: 409 }
      )
    }

    const baseUrl = (
      process.env.APP_PUBLIC_URL?.trim() || "https://geopodatki.si"
    ).replace(/\/$/, "")
    const inviteUrl = `${baseUrl}/racun?invite=${encodeURIComponent(result.rawInviteToken ?? "")}`
    const invitedBySl =
      session.user.name?.trim() || session.user.email?.trim() || "Član ekipe"
    const emailEnqueued = await enqueueEmailJob(
      client as unknown as MinimalPgQueryClient,
      {
        to: email,
        replyTo: "podpora@geopodatki.si",
        templatePayload: {
          template: "team_invite",
          companyName: result.companyName ?? "Podjetje",
          invitedBySl,
          inviteUrl,
        },
      },
      `team-invite:${companyId}:${email}:${(result.inviteTokenHash ?? "").slice(0, 12)}`
    )
    if (!emailEnqueued) {
      return NextResponse.json(
        {
          error:
            "Član je zabeležen v ekipi, vendar e-poštnega povabila ni bilo mogoče poslati. Preverite naslov ali poskusite znova.",
          emailSent: false,
        },
        { status: 502 }
      )
    }

    return NextResponse.json({ ok: true, emailSent: true })
  } catch {
    return NextResponse.json(
      { error: "Povabilo ni bilo mogoče obdelati. Poskusite znova." },
      { status: 503 }
    )
  }
}

export async function DELETE(req: NextRequest) {
  let session: Awaited<ReturnType<typeof getSessionSSR>>
  try {
    session = await getSessionSSR(req.headers)
  } catch {
    session = null
  }
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Prijava je obvezna." }, { status: 401 })
  }
  let body: unknown
  try {
    body = await req.json()
  } catch {
    body = null
  }
  const payload = (body ?? null) as null | {
    companyId?: unknown
    memberId?: unknown
  }
  const companyId =
    typeof payload?.companyId === "string" ? payload.companyId : ""
  const memberId = typeof payload?.memberId === "string" ? payload.memberId : ""
  if (!companyId || !memberId) {
    return NextResponse.json({ error: "Manjkajoči podatki." }, { status: 400 })
  }
  const client = await loadClient()
  if (!client) {
    return NextResponse.json({ error: "Baza ni dosegljiva." }, { status: 503 })
  }

  try {
    const result = await runInPaymentTransaction(
      client as unknown as PaymentPoolLike,
      async (tx) => {
        const callerRes = await tx.query<MembershipRow>(
          `SELECT id, company_id, role
           FROM ops.company_member
           WHERE company_id = $1 AND user_id = $2 AND status = 'active'
           LIMIT 1`,
          [companyId, session.user!.id]
        )
        const caller = callerRes.rows[0]
        const callerRole = caller ? normalizeRole(caller.role) : null
        if (!caller || (callerRole !== "owner" && callerRole !== "admin")) {
          return { error: "FORBIDDEN" }
        }

        const targetRes = await tx.query<MembershipRow>(
          `SELECT id, company_id, role
           FROM ops.company_member
           WHERE id = $1 AND company_id = $2
           LIMIT 1`,
          [memberId, companyId]
        )
        const target = targetRes.rows[0]
        if (!target) return { error: "NOT_FOUND" }
        if (target.role === "owner") return { error: "OWNER" }
        if (callerRole === "admin" && normalizeRole(target.role) === "admin") {
          return { error: "FORBIDDEN" }
        }

        await tx.query(
          `UPDATE ops.company_member
           SET status = 'revoked', revoked_at = now()
           WHERE id = $1`,
          [memberId]
        )
        await tx.query(
          `INSERT INTO ops.company_audit_log (
             company_id, actor_user_id, action, target_ref, metadata
           ) VALUES ($1, $2, 'team.revoke', $3, $4::jsonb)`,
          [companyId, session.user!.id, memberId, JSON.stringify({})]
        )

        return { error: null }
      }
    )

    if (result.error === "FORBIDDEN") {
      return NextResponse.json(
        { error: "Odstranitev lahko izvede le lastnik ali skrbnik podjetja." },
        { status: 403 }
      )
    }
    if (result.error === "NOT_FOUND") {
      return NextResponse.json({ error: "Član ni najden." }, { status: 404 })
    }
    if (result.error === "OWNER") {
      return NextResponse.json(
        { error: "Lastnika podjetja ni mogoče odstraniti." },
        { status: 409 }
      )
    }

    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json(
      { error: "Odstranitev člana ni uspela. Poskusite znova." },
      { status: 503 }
    )
  }
}

export async function PATCH(req: NextRequest) {
  let session: Awaited<ReturnType<typeof getSessionSSR>>
  try {
    session = await getSessionSSR(req.headers)
  } catch {
    session = null
  }
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Prijava je obvezna." }, { status: 401 })
  }
  let body: unknown
  try {
    body = await req.json()
  } catch {
    body = null
  }
  const payload = (body ?? null) as null | {
    action?: unknown
    companyId?: unknown
    memberId?: unknown
    role?: unknown
  }
  const companyId =
    typeof payload?.companyId === "string" ? payload.companyId : ""
  const memberId = typeof payload?.memberId === "string" ? payload.memberId : ""

  if (!companyId || !memberId) {
    return NextResponse.json({ error: "Manjkajoči podatki." }, { status: 400 })
  }

  const client = await loadClient()
  if (!client) {
    return NextResponse.json({ error: "Baza ni dosegljiva." }, { status: 503 })
  }

  const action =
    payload?.action === "transfer_ownership" ? "transfer_ownership" : "set_role"

  if (action === "transfer_ownership") {
    try {
      const result = await runInPaymentTransaction(
        client as unknown as PaymentPoolLike,
        async (tx) => {
          await tx.query(
            `SELECT id FROM ops.company WHERE id = $1 FOR UPDATE`,
            [companyId]
          )
          const callerRes = await tx.query<MembershipRow>(
            `SELECT id, company_id, user_id, role
             FROM ops.company_member
             WHERE company_id = $1 AND user_id = $2 AND status = 'active'
             LIMIT 1`,
            [companyId, session.user!.id]
          )
          const caller = callerRes.rows[0]
          if (!caller || caller.role !== "owner") {
            return { error: "FORBIDDEN" }
          }

          const targetRes = await tx.query<MembershipRow>(
            `SELECT id, company_id, user_id, role
             FROM ops.company_member
             WHERE id = $1 AND company_id = $2 AND status = 'active'
             LIMIT 1`,
            [memberId, companyId]
          )
          const target = targetRes.rows[0]
          if (!target || !target.user_id) return { error: "NOT_FOUND" }
          if (target.id === caller.id) return { error: "SAME_OWNER" }

          // Demote old owner first so single active owner partial unique index is preserved
          await tx.query(
            `UPDATE ops.company_member
             SET role = 'admin'
             WHERE id = $1`,
            [caller.id]
          )
          await tx.query(
            `UPDATE ops.company_member
             SET role = 'owner'
             WHERE id = $1`,
            [target.id]
          )
          await tx.query(
            `INSERT INTO ops.company_audit_log (
               company_id, actor_user_id, action, target_ref, metadata
             ) VALUES ($1, $2, 'team.transfer_ownership', $3, $4::jsonb)`,
            [
              companyId,
              session.user!.id,
              target.id,
              JSON.stringify({
                fromMemberId: caller.id,
                toMemberId: target.id,
                toUserId: target.user_id,
              }),
            ]
          )

          return { error: null }
        }
      )

      if (result.error === "FORBIDDEN") {
        return NextResponse.json(
          { error: "Lastništvo lahko prenese le trenutni lastnik podjetja." },
          { status: 403 }
        )
      }
      if (result.error === "NOT_FOUND") {
        return NextResponse.json(
          { error: "Aktivni član za prenos lastništva ni najden." },
          { status: 404 }
        )
      }
      if (result.error === "SAME_OWNER") {
        return NextResponse.json(
          { error: "Ta uporabnik je že lastnik podjetja." },
          { status: 409 }
        )
      }

      return NextResponse.json({ ok: true })
    } catch {
      return NextResponse.json(
        { error: "Prenos lastništva ni uspel. Poskusite znova." },
        { status: 503 }
      )
    }
  }

  const rawNextRole =
    typeof payload?.role === "string"
      ? payload.role === "manager"
        ? "admin"
        : payload.role
      : null
  const nextRole =
    rawNextRole && ASSIGNABLE_ROLES.has(rawNextRole as CompanyMemberRole)
      ? (rawNextRole as CompanyMemberRole)
      : null
  if (!nextRole) {
    return NextResponse.json(
      {
        error:
          "Dovoljene vloge so 'admin' (Skrbnik), 'moderator' (Moderator) in 'member' (Član).",
      },
      { status: 400 }
    )
  }

  try {
    const result = await runInPaymentTransaction(
      client as unknown as PaymentPoolLike,
      async (tx) => {
        const callerRes = await tx.query<MembershipRow>(
          `SELECT id, company_id, role
           FROM ops.company_member
           WHERE company_id = $1 AND user_id = $2 AND status = 'active'
           LIMIT 1`,
          [companyId, session.user!.id]
        )
        const caller = callerRes.rows[0]
        const callerRole = caller ? normalizeRole(caller.role) : null
        if (!caller || (callerRole !== "owner" && callerRole !== "admin")) {
          return { error: "FORBIDDEN" }
        }

        const targetRes = await tx.query<MembershipRow>(
          `SELECT id, company_id, role
           FROM ops.company_member
           WHERE id = $1 AND company_id = $2
           LIMIT 1`,
          [memberId, companyId]
        )
        const target = targetRes.rows[0]
        if (!target) return { error: "NOT_FOUND" }
        if (target.role === "owner") return { error: "OWNER" }
        if (
          callerRole === "admin" &&
          (normalizeRole(target.role) === "admin" || nextRole === "admin")
        ) {
          return { error: "FORBIDDEN" }
        }

        await tx.query(
          `UPDATE ops.company_member
           SET role = $2
           WHERE id = $1`,
          [memberId, nextRole]
        )
        await tx.query(
          `INSERT INTO ops.company_audit_log (
             company_id, actor_user_id, action, target_ref, metadata
           ) VALUES ($1, $2, 'team.role_change', $3, $4::jsonb)`,
          [
            companyId,
            session.user!.id,
            memberId,
            JSON.stringify({ previousRole: target.role, newRole: nextRole }),
          ]
        )

        return { error: null }
      }
    )

    if (result.error === "FORBIDDEN") {
      return NextResponse.json(
        { error: "Vlogo lahko spreminjata le lastnik in skrbnik podjetja." },
        { status: 403 }
      )
    }
    if (result.error === "NOT_FOUND") {
      return NextResponse.json({ error: "Član ni najden." }, { status: 404 })
    }
    if (result.error === "OWNER") {
      return NextResponse.json(
        {
          error:
            "Vloge lastnika ni mogoče spremeniti neposredno. Uporabite prenos lastništva.",
        },
        { status: 409 }
      )
    }

    return NextResponse.json({ ok: true, role: nextRole })
  } catch {
    return NextResponse.json(
      { error: "Sprememba vloge ni uspela. Poskusite znova." },
      { status: 503 }
    )
  }
}
