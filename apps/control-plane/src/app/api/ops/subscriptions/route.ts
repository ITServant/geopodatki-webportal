import { executeModOpsCommand } from "@itservant/mod-ops"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { getOpsSqlExecutor } from "@/lib/ops-db"
import { authErrorResponse, verifySameOrigin } from "@/lib/ops-request"
import {
  renderDirectEmailHtml,
  sendAndLogDirectEmail,
} from "@/lib/resend-mailer"

const ModeSchema = z.enum(["live", "test", "all"]).default("live")

export const SubscriptionActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("suspend"),
    subscriptionId: z.string().uuid(),
    reason: z.string().trim().min(3).max(500),
  }),
  z.object({
    action: z.literal("reactivate"),
    subscriptionId: z.string().uuid(),
    reason: z.string().trim().max(500).optional(),
  }),
  z.object({
    action: z.literal("extend_period"),
    subscriptionId: z.string().uuid(),
    days: z.number().int().min(1).max(365),
    reason: z.string().trim().min(3).max(500),
  }),
  z.object({
    action: z.literal("cancel_at_period_end"),
    subscriptionId: z.string().uuid(),
    enabled: z.boolean().default(true),
    reason: z.string().trim().max(500).optional(),
  }),
  z.object({
    action: z.literal("cancel_now"),
    subscriptionId: z.string().uuid(),
    reason: z.string().trim().min(3).max(500),
  }),
  z.object({
    action: z.literal("send_reminder"),
    subscriptionId: z.string().uuid(),
    customNote: z.string().trim().max(1000).optional(),
  }),
])

export interface AdminSubscriptionRow {
  id: string
  user_id: string
  user_email: string | null
  user_name: string | null
  company_id: string | null
  billing_company_id: string | null
  billing_company_name: string | null
  billing_company_tax_number: string | null
  stripe_subscription_id: string | null
  sku: string
  pending_sku: string | null
  scheduled_change_at: string | null
  status: "active" | "past_due" | "canceled" | "incomplete" | "trialing"
  current_period_end: string | null
  cancel_at_period_end: boolean
  is_test_mode: boolean
  seats_limit: number
  seats_used: number
  created_at: string
  updated_at: string
}

async function callStripeSubscriptionApi(
  stripeSecret: string,
  stripeSubId: string,
  method: "POST" | "DELETE",
  params?: URLSearchParams
): Promise<{ ok: boolean; error: string | null }> {
  try {
    const url = `https://api.stripe.com/v1/subscriptions/${encodeURIComponent(stripeSubId)}`
    const res = await fetch(url, {
      method,
      headers: {
        authorization: `Bearer ${stripeSecret}`,
        ...(method === "POST"
          ? { "content-type": "application/x-www-form-urlencoded" }
          : undefined),
      },
      body: method === "POST" && params ? params.toString() : undefined,
      signal: AbortSignal.timeout(8000),
    })
    if (res.ok) {
      return { ok: true, error: null }
    }
    let text = ""
    try {
      text = await res.text()
    } catch {
      text = ""
    }

    return {
      ok: false,
      error: `Stripe HTTP ${String(res.status)}: ${text.slice(0, 200)}`,
    }
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error ? err.message : "Napaka pri klicu Stripe API.",
    }
  }
}

export async function GET(req: NextRequest) {
  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
  }

  const sql = getOpsSqlExecutor()
  const stripeConfigured = Boolean(process.env.STRIPE_SECRET_KEY?.trim())
  if (!sql) {
    return NextResponse.json({
      subscriptions: [],
      stripeConfigured,
      mode: "live",
    })
  }

  const modeParsed = ModeSchema.safeParse(
    req.nextUrl.searchParams.get("mode") ?? "live"
  )
  const mode = modeParsed.success ? modeParsed.data : "live"
  const q = req.nextUrl.searchParams.get("q")?.trim() ?? ""
  const like = q ? `%${q}%` : null

  try {
    const res = await sql.query<AdminSubscriptionRow>(
      `SELECT s.id,
              s.user_id,
              u.email AS user_email,
              u.name AS user_name,
              s.company_id,
              s.billing_company_id,
              c.legal_name AS billing_company_name,
              c.tax_number AS billing_company_tax_number,
              s.stripe_subscription_id,
              s.sku,
              s.pending_sku,
              s.scheduled_change_at::text AS scheduled_change_at,
              s.status,
              s.current_period_end::text AS current_period_end,
              COALESCE(s.cancel_at_period_end, false) AS cancel_at_period_end,
              COALESCE(s.is_test_mode, false) AS is_test_mode,
              COALESCE(
                (
                  SELECT il.seats_cap
                  FROM ops.org_institutional_license il
                  WHERE il.company_id = s.billing_company_id
                    AND il.status = 'active'
                    AND CURRENT_DATE BETWEEN il.annual_period_start AND il.annual_period_end
                  ORDER BY il.annual_period_end DESC
                  LIMIT 1
                ),
                (
                  SELECT fe.limit_int
                  FROM ops.feature_entitlement fe
                  WHERE fe.feature_key = 'seats'
                    AND fe.tier = CASE
                      WHEN s.sku LIKE '%institutional%' THEN 'institutional'
                      WHEN s.sku LIKE 'b2b_studio%' THEN 'studio'
                      WHEN s.sku LIKE 'b2b_pro_plus%' THEN 'pro_plus'
                      WHEN s.sku LIKE 'b2b_pro%' THEN 'pro'
                      ELSE 'free'
                    END
                  LIMIT 1
                ),
                1
              )::int AS seats_limit,
              COALESCE((
                SELECT COUNT(*)::int
                FROM ops.company_member cm
                WHERE cm.company_id = COALESCE(s.billing_company_id, s.company_id)
                  AND cm.status IN ('active', 'invited')
              ), 0)::int AS seats_used,
              s.created_at::text AS created_at,
              s.updated_at::text AS updated_at
       FROM ops.subscription s
       LEFT JOIN "user" u ON u.id = s.user_id
       LEFT JOIN ops.company c ON c.id = COALESCE(s.billing_company_id, s.company_id)
       WHERE (
         $1::text = 'all'
         OR ($1::text = 'live' AND COALESCE(s.is_test_mode, false) = false)
         OR ($1::text = 'test' AND COALESCE(s.is_test_mode, false) = true)
       )
       AND (
         $2::text IS NULL
         OR COALESCE(u.email, '') ILIKE $2
         OR COALESCE(c.legal_name, '') ILIKE $2
         OR s.sku ILIKE $2
         OR COALESCE(s.stripe_subscription_id, '') ILIKE $2
       )
       ORDER BY s.created_at DESC
       LIMIT 100`,
      [mode, like]
    )

    return NextResponse.json({
      subscriptions: res.rows,
      stripeConfigured,
      mode,
    })
  } catch (err) {
    console.error("[ops/subscriptions] GET failed", err)

    return NextResponse.json(
      { error: "Napaka pri nalaganju naročnin." },
      { status: 500 }
    )
  }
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
    return NextResponse.json({ error: "Neveljaven JSON." }, { status: 400 })
  }

  const parsed = SubscriptionActionSchema.safeParse(rawBody)
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Neveljavni podatki za upravljanje naročnine.",
        issues: parsed.error.issues,
      },
      { status: 400 }
    )
  }

  const body = parsed.data
  const actorId = auth.actor ?? "operator"
  const stripeSecret = process.env.STRIPE_SECRET_KEY?.trim() || ""

  const subRes = await sql.query<{
    id: string
    user_id: string
    user_email: string | null
    user_name: string | null
    sku: string
    status: string
    stripe_subscription_id: string | null
    current_period_end: string | null
    cancel_at_period_end: boolean
  }>(
    `SELECT s.id,
            s.user_id,
            u.email AS user_email,
            u.name AS user_name,
            s.sku,
            s.status,
            s.stripe_subscription_id,
            s.current_period_end::text AS current_period_end,
            COALESCE(s.cancel_at_period_end, false) AS cancel_at_period_end
     FROM ops.subscription s
     LEFT JOIN "user" u ON u.id = s.user_id
     WHERE s.id = $1
     LIMIT 1`,
    [body.subscriptionId]
  )
  const sub = subRes.rows[0]
  if (!sub) {
    return NextResponse.json(
      { error: "Naročnina ni bila najdena." },
      { status: 404 }
    )
  }

  let stripeSynced = false
  let localOverride = false

  if (body.action === "suspend") {
    if (sub.stripe_subscription_id && stripeSecret) {
      const p = new URLSearchParams({ "pause_collection[behavior]": "void" })
      const st = await callStripeSubscriptionApi(
        stripeSecret,
        sub.stripe_subscription_id,
        "POST",
        p
      )
      stripeSynced = st.ok
      if (!st.ok) {
        return NextResponse.json(
          {
            error: `Začasna ustavitev na Stripe ni uspela: ${st.error ?? "neznana napaka"}`,
          },
          { status: 502 }
        )
      }
    } else {
      localOverride = true
    }

    // Use 'incomplete' (valid CHECK status) so access is revoked immediately
    // (entitlements require status IN ('active', 'trialing')) without
    // triggering billing.dunning_tick's 'past_due' auto-cancel emails.
    await sql.query(
      `UPDATE ops.subscription
       SET status = 'incomplete',
           updated_at = now()
       WHERE id = $1`,
      [sub.id]
    )
    if (sub.stripe_subscription_id) {
      await sql.query(
        `UPDATE ops.order_ext
         SET subscription_status = 'incomplete'
         WHERE stripe_subscription_id = $1`,
        [sub.stripe_subscription_id]
      )
    }

    await executeModOpsCommand(sql, {
      commandName: "company.verify",
      idempotencyKey: `sub-suspend:${sub.id}:${String(Date.now())}`,
      actorId,
      actorRole: "Operator",
      payload: {
        action: "subscription.suspend",
        subscriptionId: sub.id,
        reason: body.reason,
        stripeSynced,
        localOverride,
      },
    })

    return NextResponse.json({
      ok: true,
      action: body.action,
      status: "incomplete",
      stripeSynced,
      localOverride,
    })
  }

  if (body.action === "reactivate") {
    if (sub.stripe_subscription_id && stripeSecret) {
      const p = new URLSearchParams({
        pause_collection: "",
        cancel_at_period_end: "false",
      })
      const st = await callStripeSubscriptionApi(
        stripeSecret,
        sub.stripe_subscription_id,
        "POST",
        p
      )
      stripeSynced = st.ok
      if (!st.ok) {
        return NextResponse.json(
          {
            error: `Ponovna aktivacija na Stripe ni uspela: ${st.error ?? "neznana napaka"}`,
          },
          { status: 502 }
        )
      }
    } else {
      localOverride = true
    }

    await sql.query(
      `UPDATE ops.subscription
       SET status = 'active',
           cancel_at_period_end = false,
           updated_at = now()
       WHERE id = $1`,
      [sub.id]
    )
    if (sub.stripe_subscription_id) {
      await sql.query(
        `UPDATE ops.order_ext
         SET subscription_status = 'active',
             cancel_at_period_end = false
         WHERE stripe_subscription_id = $1`,
        [sub.stripe_subscription_id]
      )
    }

    await executeModOpsCommand(sql, {
      commandName: "company.verify",
      idempotencyKey: `sub-reactivate:${sub.id}:${String(Date.now())}`,
      actorId,
      actorRole: "Operator",
      payload: {
        action: "subscription.reactivate",
        subscriptionId: sub.id,
        reason: body.reason ?? null,
        stripeSynced,
        localOverride,
      },
    })

    return NextResponse.json({
      ok: true,
      action: body.action,
      status: "active",
      stripeSynced,
      localOverride,
    })
  }

  if (body.action === "extend_period") {
    const updRes = await sql.query<{ current_period_end: string }>(
      `UPDATE ops.subscription
       SET current_period_end = GREATEST(COALESCE(current_period_end, now()), now()) + make_interval(days => $2),
           updated_at = now()
       WHERE id = $1
       RETURNING current_period_end::text AS current_period_end`,
      [sub.id, body.days]
    )
    const nextPeriodEnd = updRes.rows[0]?.current_period_end ?? null
    if (sub.stripe_subscription_id && nextPeriodEnd) {
      await sql.query(
        `UPDATE ops.order_ext
         SET current_period_end = $2::timestamptz
         WHERE stripe_subscription_id = $1
           AND parent_order_id IS NULL`,
        [sub.stripe_subscription_id, nextPeriodEnd]
      )
    }

    await executeModOpsCommand(sql, {
      commandName: "company.verify",
      idempotencyKey: `sub-extend:${sub.id}:${String(Date.now())}`,
      actorId,
      actorRole: "Operator",
      payload: {
        action: "subscription.extend_period",
        subscriptionId: sub.id,
        days: body.days,
        reason: body.reason,
        nextPeriodEnd,
      },
    })

    return NextResponse.json({
      ok: true,
      action: body.action,
      current_period_end: nextPeriodEnd,
      localOverride: Boolean(sub.stripe_subscription_id),
    })
  }

  if (body.action === "cancel_at_period_end") {
    if (sub.stripe_subscription_id && stripeSecret) {
      const p = new URLSearchParams({
        cancel_at_period_end: body.enabled ? "true" : "false",
      })
      const st = await callStripeSubscriptionApi(
        stripeSecret,
        sub.stripe_subscription_id,
        "POST",
        p
      )
      stripeSynced = st.ok
      if (!st.ok) {
        return NextResponse.json(
          {
            error: `Posodobitev preklica na Stripe ni uspela: ${st.error ?? "neznana napaka"}`,
          },
          { status: 502 }
        )
      }
    } else {
      localOverride = true
    }

    await sql.query(
      `UPDATE ops.subscription
       SET cancel_at_period_end = $2,
           updated_at = now()
       WHERE id = $1`,
      [sub.id, body.enabled]
    )
    if (sub.stripe_subscription_id) {
      await sql.query(
        `UPDATE ops.order_ext
         SET cancel_at_period_end = $2
         WHERE stripe_subscription_id = $1`,
        [sub.stripe_subscription_id, body.enabled]
      )
    }

    await executeModOpsCommand(sql, {
      commandName: "company.verify",
      idempotencyKey: `sub-cancel-eop:${sub.id}:${String(body.enabled)}:${String(Date.now())}`,
      actorId,
      actorRole: "Operator",
      payload: {
        action: "subscription.cancel_at_period_end",
        subscriptionId: sub.id,
        enabled: body.enabled,
        reason: body.reason ?? null,
        stripeSynced,
        localOverride,
      },
    })

    return NextResponse.json({
      ok: true,
      action: body.action,
      cancel_at_period_end: body.enabled,
      stripeSynced,
      localOverride,
    })
  }

  if (body.action === "cancel_now") {
    let stripeError: string | null = null
    if (sub.stripe_subscription_id && stripeSecret) {
      const st = await callStripeSubscriptionApi(
        stripeSecret,
        sub.stripe_subscription_id,
        "DELETE"
      )
      stripeSynced = st.ok
      stripeError = st.error
      if (!st.ok) {
        return NextResponse.json(
          {
            error: `Takojšen preklic na Stripe ni uspel: ${st.error ?? "neznana napaka"}`,
          },
          { status: 502 }
        )
      }
    } else {
      localOverride = true
    }

    await sql.query(
      `UPDATE ops.subscription
       SET status = 'canceled',
           cancel_at_period_end = true,
           updated_at = now()
       WHERE id = $1`,
      [sub.id]
    )
    if (sub.stripe_subscription_id) {
      await sql.query(
        `UPDATE ops.order_ext
         SET subscription_status = 'canceled',
             cancel_at_period_end = true
         WHERE stripe_subscription_id = $1`,
        [sub.stripe_subscription_id]
      )
    }

    await executeModOpsCommand(sql, {
      commandName: "company.verify",
      idempotencyKey: `sub-cancel-now:${sub.id}:${String(Date.now())}`,
      actorId,
      actorRole: "Operator",
      payload: {
        action: "subscription.cancel_now",
        subscriptionId: sub.id,
        reason: body.reason,
        stripeSynced,
        localOverride,
      },
    })

    return NextResponse.json({
      ok: true,
      action: body.action,
      status: "canceled",
      stripeSynced,
      localOverride,
      stripeError,
    })
  }

  // send_reminder
  const toEmail = sub.user_email?.trim()
  if (!toEmail) {
    return NextResponse.json(
      { error: "Uporabnik nima nastavljenega e-naslova." },
      { status: 400 }
    )
  }

  const appUrl = (
    process.env.APP_PUBLIC_URL?.trim() || "https://geopodatki.si"
  ).replace(/\/$/, "")
  const racunUrl = `${appUrl}/racun`
  const periodLabel = sub.current_period_end
    ? (() => {
        const d = new Date(sub.current_period_end)

        return d.toLocaleDateString("sl-SI")
      })()
    : "kmalu"
  const subject = `Opomnik za podaljšanje / plačilo naročnine Geopodatki.si (${sub.sku})`
  const noteBlock = body.customNote ? `\n\nOpomba: ${body.customNote}` : ""
  const text = `Pozdravljeni${sub.user_name ? ` ${sub.user_name}` : ""},

pošiljamo vam prijazen opomnik glede vaše naročnine (${sub.sku}) na portalu Geopodatki.si.
Trenutno stanje: ${sub.status} · Veljavnost obdobja: ${periodLabel}.${noteBlock}

Podrobnosti naročnine, plačilno sredstvo in račune lahko pregledate ali posodobite na strani Moj račun:
${racunUrl}

Lep pozdrav,
Ekipa Geopodatki.si`

  const emailResult = await sendAndLogDirectEmail(sql, {
    to: toEmail,
    subject,
    text,
    html: renderDirectEmailHtml({
      subject,
      bodyText: text,
      ctaLabel: "Odpri Moj račun",
      ctaUrl: racunUrl,
    }),
    template: "subscription_admin_reminder",
    dedupeScope: `sub_reminder:${sub.id}`,
    replyTo: "podpora@geopodatki.si",
  })

  await executeModOpsCommand(sql, {
    commandName: "company.verify",
    idempotencyKey: `sub-reminder:${sub.id}:${String(Date.now())}`,
    actorId,
    actorRole: "Operator",
    payload: {
      action: "subscription.send_reminder",
      subscriptionId: sub.id,
      to: toEmail,
      emailSent: emailResult.sent,
    },
  })

  if (!emailResult.sent) {
    return NextResponse.json(
      {
        error: emailResult.error ?? "Pošiljanje opomnika ni uspelo.",
        emailResult,
      },
      { status: emailResult.mode === "skipped_no_key" ? 503 : 502 }
    )
  }

  return NextResponse.json({ ok: true, action: body.action, emailResult })
}
