import {
  B2B_QUOTA_TIERS,
  classifyPlanChangeDetails,
  enqueueEmailJob,
  extractStripeSubscriptionPeriod,
  getPlanChangeSpec,
  isPlanChangeSku,
  type B2bQuotaSku,
  type MinimalPgQueryClient,
} from "@itservant/mod-ops"
import { getAppDb } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"

import { getSessionSSR } from "@/lib/auth"

interface DrizzleSessionClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

interface StripeSubscriptionSnapshot {
  schedule?: null | string | { id?: string }
  current_period_start?: number
  current_period_end?: number
  items?: {
    data?: {
      id?: string
      current_period_start?: number
      current_period_end?: number
      price?: {
        id?: string
        product?: string | { id?: string }
      }
    }[]
  }
}

type TimestampValue = string | Date | null

interface ActiveSubscriptionRow {
  order_id: string
  stripe_subscription_id: string
  current_period_end: TimestampValue
  order_sku: string
  sub_sku: string | null
  sub_pending_sku: string | null
  sub_scheduled_change_at: TimestampValue
  sub_period_end: TimestampValue
}

function isSameOrigin(req: NextRequest): boolean {
  const originHeader = req.headers.get("origin")?.trim()
  if (!originHeader) {
    // Allow same-origin requests where browsers omit Origin (e.g. non-CORS tools/tests)
    return true
  }
  let originUrl: URL
  try {
    originUrl = new URL(originHeader)
  } catch {
    return false
  }
  const hostHeader =
    req.headers.get("x-forwarded-host")?.trim() ||
    req.headers.get("host")?.trim()
  if (hostHeader && originUrl.host === hostHeader) {
    return true
  }
  const appUrlRaw = process.env.APP_PUBLIC_URL?.trim()
  if (appUrlRaw) {
    try {
      const appUrl = new URL(appUrlRaw)
      if (originUrl.origin === appUrl.origin) {
        return true
      }
    } catch {
      // Ignore malformed APP_PUBLIC_URL
    }
  }
  try {
    const reqUrl = new URL(req.url)
    if (originUrl.origin === reqUrl.origin) {
      return true
    }
  } catch {
    // Ignore malformed req.url
  }

  return false
}

function extractScheduleId(
  schedule: StripeSubscriptionSnapshot["schedule"]
): string | null {
  if (typeof schedule === "string" && schedule.trim()) {
    return schedule.trim()
  }
  if (
    schedule &&
    typeof schedule === "object" &&
    typeof schedule.id === "string"
  ) {
    return schedule.id.trim() || null
  }

  return null
}

/**
 * Option B FURS-compliant in-app B2B subscription change:
 * - Immediate Upgrade (`targetAmountCents > currentAmountCents`):
 *   Releases any active Stripe Subscription Schedule first, then updates the
 *   subscription with `proration_behavior=always_invoice` +
 *   `payment_behavior=error_if_incomplete`, producing a single positive
 *   proration invoice that flows cleanly into Minimax. DB is NEVER mutated if
 *   Stripe rejects or throws.
 * - Period-End Downgrade (`targetAmountCents < currentAmountCents`):
 *   Never issues a negative mid-cycle proration or 0 EUR invoice. Creates or
 *   updates a Stripe Subscription Schedule (`end_behavior=release`, phase 1 =
 *   current price until `current_period_end`, phase 2 = target lower price with
 *   `proration_behavior=none`), and persists `pending_sku` +
 *   `scheduled_change_at` on `ops.subscription`.
 */
export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) {
    return NextResponse.json(
      { error: "Zahteva z drugega izvora ni dovoljena." },
      { status: 403 }
    )
  }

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
    body = null
  }
  const targetSkuRaw =
    typeof (body as null | { targetSku?: unknown })?.targetSku === "string"
      ? (body as { targetSku: string }).targetSku.trim()
      : ""
  if (!isPlanChangeSku(targetSkuRaw)) {
    return NextResponse.json(
      { error: "Izbrani paket ni veljaven za spremembo naročnine." },
      { status: 400 }
    )
  }
  const targetSpec = getPlanChangeSpec(targetSkuRaw)
  if (!targetSpec) {
    return NextResponse.json(
      { error: "Izbrani paket ni na voljo." },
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

  const db = getAppDb(conn) as unknown as {
    $client?: DrizzleSessionClient
    session?: { client?: DrizzleSessionClient }
  }
  const client = db.$client ?? db.session?.client
  if (!client) {
    return NextResponse.json(
      { error: "Podatkovna baza trenutno ni na voljo." },
      { status: 503 }
    )
  }

  const membershipRes = await client.query(
    `SELECT company_id, role
     FROM ops.company_member
     WHERE user_id = $1 AND status = 'active'
     ORDER BY (role = 'owner') DESC
     LIMIT 1`,
    [session.user.id]
  )
  const membership = membershipRes.rows[0] as
    | undefined
    | { company_id?: string; role?: string }
  if (membership?.role && membership.role !== "owner") {
    return NextResponse.json(
      { error: "Sprememba paketa je dovoljena samo lastniku podjetja." },
      { status: 403 }
    )
  }

  const subRes = await client.query(
    `SELECT o.order_id,
            o.stripe_subscription_id,
            o.current_period_end,
            pv.sku AS order_sku,
            s.sku AS sub_sku,
            s.pending_sku AS sub_pending_sku,
            s.scheduled_change_at AS sub_scheduled_change_at,
            s.current_period_end AS sub_period_end
     FROM ops.order_ext o
     JOIN pricing.price_version pv ON pv.id = o.price_version_id
     LEFT JOIN ops.subscription s ON s.stripe_subscription_id = o.stripe_subscription_id
     WHERE (
         o.user_id = $1
         OR ($2::uuid IS NOT NULL AND o.company_id = $2::uuid)
       )
       AND o.payment_state = 'paid'
       AND o.stripe_subscription_id IS NOT NULL
       AND o.parent_order_id IS NULL
       AND COALESCE(o.subscription_status, 'active') IN ('active', 'trialing', 'past_due')
     ORDER BY o.created_at DESC
     LIMIT 1`,
    [session.user.id, membership?.company_id ?? null]
  )
  const activeSub = subRes.rows[0] as ActiveSubscriptionRow | undefined

  if (!activeSub) {
    return NextResponse.json(
      { error: "Aktivne naročnine Stripe ni bilo mogoče najti." },
      { status: 404 }
    )
  }

  const currentSku = activeSub.sub_sku || activeSub.order_sku
  if (!isPlanChangeSku(currentSku)) {
    return NextResponse.json(
      { error: "Trenutni paket ne podpira neposredne spremembe." },
      { status: 409 }
    )
  }

  const stripeSecret = process.env.STRIPE_SECRET_KEY?.trim()
  const encodedSubId = encodeURIComponent(activeSub.stripe_subscription_id)

  const { direction, changeReason } = classifyPlanChangeDetails(
    currentSku,
    targetSkuRaw
  )
  if (direction === "same") {
    if (activeSub.sub_pending_sku) {
      if (stripeSecret) {
        let stripeSub: StripeSubscriptionSnapshot
        try {
          const getRes = await fetch(
            `https://api.stripe.com/v1/subscriptions/${encodedSubId}`,
            {
              method: "GET",
              headers: { authorization: `Bearer ${stripeSecret}` },
              signal: AbortSignal.timeout(8000),
            }
          )
          if (!getRes.ok) {
            return NextResponse.json(
              { error: "Branje naročnine v sistemu Stripe ni uspelo." },
              { status: 502 }
            )
          }
          stripeSub = (await getRes.json()) as StripeSubscriptionSnapshot
        } catch {
          return NextResponse.json(
            { error: "Branje naročnine v sistemu Stripe ni uspelo." },
            { status: 502 }
          )
        }

        const existingScheduleId = extractScheduleId(stripeSub.schedule)
        if (existingScheduleId) {
          try {
            const relRes = await fetch(
              `https://api.stripe.com/v1/subscription_schedules/${encodeURIComponent(existingScheduleId)}/release`,
              {
                method: "POST",
                headers: { authorization: `Bearer ${stripeSecret}` },
                signal: AbortSignal.timeout(8000),
              }
            )
            if (!relRes.ok) {
              return NextResponse.json(
                {
                  error:
                    "Sproščanje zakazane spremembe v sistemu Stripe ni uspelo.",
                },
                { status: 502 }
              )
            }
          } catch {
            return NextResponse.json(
              {
                error:
                  "Sproščanje zakazane spremembe v sistemu Stripe ni uspelo.",
              },
              { status: 502 }
            )
          }
        }
      }

      await client.query(
        `UPDATE ops.subscription
         SET pending_sku = NULL,
             scheduled_change_at = NULL,
             updated_at = now()
         WHERE stripe_subscription_id = $1`,
        [activeSub.stripe_subscription_id]
      )

      return NextResponse.json({
        ok: true,
        changeType: "cancel_scheduled",
        changeReason: "same",
        immediate: false,
        currentSku,
        pendingSku: null,
        effectiveAt: null,
        message:
          "Zakazana sprememba paketa je preklicana — ostajate na trenutnem paketu.",
      })
    }

    return NextResponse.json(
      { error: "Izbrani paket je že aktiven." },
      { status: 400 }
    )
  }

  const periodEndRaw = activeSub.current_period_end ?? activeSub.sub_period_end
  let fallbackEffectiveAt: string | null = null
  if (periodEndRaw) {
    const d = new Date(periodEndRaw)
    fallbackEffectiveAt = d.toISOString()
  }

  if (direction === "upgrade") {
    let stripePeriodEndIso: string | null = fallbackEffectiveAt

    if (stripeSecret) {
      let stripeSub: StripeSubscriptionSnapshot
      try {
        const getRes = await fetch(
          `https://api.stripe.com/v1/subscriptions/${encodedSubId}`,
          {
            method: "GET",
            headers: { authorization: `Bearer ${stripeSecret}` },
            signal: AbortSignal.timeout(8000),
          }
        )
        if (!getRes.ok) {
          return NextResponse.json(
            { error: "Branje naročnine v sistemu Stripe ni uspelo." },
            { status: 502 }
          )
        }
        stripeSub = (await getRes.json()) as StripeSubscriptionSnapshot
      } catch {
        return NextResponse.json(
          { error: "Branje naročnine v sistemu Stripe ni uspelo." },
          { status: 502 }
        )
      }

      const firstItem = stripeSub.items?.data?.[0]
      if (!firstItem?.id) {
        return NextResponse.json(
          { error: "Postavke naročnine Stripe ni bilo mogoče prebrati." },
          { status: 502 }
        )
      }

      // Release any active Subscription Schedule before mutating items directly.
      const existingScheduleId = extractScheduleId(stripeSub.schedule)
      if (existingScheduleId) {
        try {
          const relRes = await fetch(
            `https://api.stripe.com/v1/subscription_schedules/${encodeURIComponent(existingScheduleId)}/release`,
            {
              method: "POST",
              headers: { authorization: `Bearer ${stripeSecret}` },
              signal: AbortSignal.timeout(8000),
            }
          )
          if (!relRes.ok) {
            return NextResponse.json(
              {
                error:
                  "Sproščanje zakazane spremembe v sistemu Stripe ni uspelo.",
              },
              { status: 502 }
            )
          }
        } catch {
          return NextResponse.json(
            {
              error:
                "Sproščanje zakazane spremembe v sistemu Stripe ni uspelo.",
            },
            { status: 502 }
          )
        }
      }

      const productId =
        typeof firstItem.price?.product === "string"
          ? firstItem.price.product
          : firstItem.price?.product?.id

      const updateBody = new URLSearchParams({
        proration_behavior: "always_invoice",
        payment_behavior: "error_if_incomplete",
        cancel_at_period_end: "false",
        "items[0][id]": firstItem.id,
        "items[0][price_data][currency]": "eur",
        "items[0][price_data][unit_amount]": String(targetSpec.amountCents),
        "items[0][price_data][recurring][interval]": targetSpec.stripeInterval,
        "metadata[target_sku]": targetSkuRaw,
        "metadata[change_type]": "upgrade",
        "metadata[pending_sku]": "",
      })
      if (productId) {
        updateBody.set("items[0][price_data][product]", productId)
      }

      let updateRes: Response
      try {
        updateRes = await fetch(
          `https://api.stripe.com/v1/subscriptions/${encodedSubId}`,
          {
            method: "POST",
            headers: {
              authorization: `Bearer ${stripeSecret}`,
              "content-type": "application/x-www-form-urlencoded",
            },
            body: updateBody.toString(),
            signal: AbortSignal.timeout(10000),
          }
        )
      } catch {
        return NextResponse.json(
          {
            error:
              "Takojšnja nadgradnja v sistemu Stripe ni uspela (napaka povezave).",
          },
          { status: 502 }
        )
      }
      if (!updateRes.ok) {
        return NextResponse.json(
          {
            error:
              "Takojšnja nadgradnja v sistemu Stripe ni uspela (preverite plačilno kartico).",
          },
          { status: 502 }
        )
      }
      const updatedSub = (await updateRes.json()) as StripeSubscriptionSnapshot
      const { periodEndSec: updatedPeriodEndSec } =
        extractStripeSubscriptionPeriod(updatedSub)
      if (typeof updatedPeriodEndSec === "number") {
        const d = new Date(updatedPeriodEndSec * 1000)
        stripePeriodEndIso = d.toISOString()
      }
    }

    const pvRes = await client.query(
      `SELECT id
       FROM pricing.price_version
       WHERE sku = $1 AND effective_from <= now()
       ORDER BY effective_from DESC
       LIMIT 1`,
      [targetSkuRaw]
    )
    const targetPvId =
      (pvRes.rows[0] as undefined | { id?: string })?.id ?? null

    await client.query(
      `UPDATE ops.subscription
       SET sku = $2,
           pending_sku = NULL,
           scheduled_change_at = NULL,
           cancel_at_period_end = false,
           current_period_end = COALESCE($3::timestamptz, current_period_end),
           updated_at = now()
       WHERE stripe_subscription_id = $1`,
      [activeSub.stripe_subscription_id, targetSkuRaw, stripePeriodEndIso]
    )
    if (targetPvId) {
      await client.query(
        `UPDATE ops.order_ext
         SET price_version_id = $2,
             cancel_at_period_end = false,
             current_period_end = COALESCE($3::timestamptz, current_period_end)
         WHERE order_id = $1`,
        [activeSub.order_id, targetPvId, stripePeriodEndIso]
      )
    }

    const nowIso = new Date()
    const recipientEmail = session.user.email?.trim()
    if (recipientEmail) {
      try {
        const appUrl =
          process.env.APP_PUBLIC_URL?.trim() || "https://geopodatki.si"
        const monthlyCredits =
          B2B_QUOTA_TIERS[targetSkuRaw as B2bQuotaSku]?.monthlyReports ?? 0
        await enqueueEmailJob(
          client as unknown as MinimalPgQueryClient,
          {
            to: recipientEmail,
            replyTo: "podpora@geopodatki.si",
            templatePayload: {
              template: "subscription_activated",
              tierLabelSl: targetSpec.nameSl,
              monthlyCredits,
              accountUrl: `${appUrl}/racun`,
              amountEurCents: targetSpec.amountCents,
            },
          },
          `sub-upgrade:${activeSub.stripe_subscription_id}:${targetSkuRaw}:${nowIso.toISOString().slice(0, 10)}`
        )
      } catch (err) {
        console.warn("[subscription/change] upgrade email enqueue failed", {
          error: err instanceof Error ? err.message : String(err),
        })
      }
    }

    return NextResponse.json({
      ok: true,
      changeType: "upgrade",
      immediate: true,
      currentSku,
      targetSku: targetSkuRaw,
      effectiveAt: nowIso.toISOString(),
      message:
        "Takojšnja nadgradnja je uspešna — zaračuna se samo sorazmerna razlika.",
    })
  }

  // Downgrade: strictly period-end via Stripe Subscription Schedule (no negative
  // mid-cycle proration or 0 EUR invoice).
  let effectiveAtIso = fallbackEffectiveAt
  let stripeScheduleId: string | null = null

  if (stripeSecret) {
    let stripeSub: StripeSubscriptionSnapshot
    try {
      const getRes = await fetch(
        `https://api.stripe.com/v1/subscriptions/${encodedSubId}`,
        {
          method: "GET",
          headers: { authorization: `Bearer ${stripeSecret}` },
          signal: AbortSignal.timeout(8000),
        }
      )
      if (!getRes.ok) {
        return NextResponse.json(
          { error: "Branje naročnine v sistemu Stripe ni uspelo." },
          { status: 502 }
        )
      }
      stripeSub = (await getRes.json()) as StripeSubscriptionSnapshot
    } catch {
      return NextResponse.json(
        { error: "Branje naročnine v sistemu Stripe ni uspelo." },
        { status: 502 }
      )
    }

    const firstItem = stripeSub.items?.data?.[0]
    const currentPriceId = firstItem?.price?.id
    const productId =
      typeof firstItem?.price?.product === "string"
        ? firstItem.price.product
        : firstItem?.price?.product?.id
    const { periodStartSec, periodEndSec } =
      extractStripeSubscriptionPeriod(stripeSub)

    if (
      !currentPriceId ||
      !productId ||
      typeof periodStartSec !== "number" ||
      typeof periodEndSec !== "number"
    ) {
      return NextResponse.json(
        {
          error:
            "Podatkov obračunskega obdobja v sistemu Stripe ni bilo mogoče prebrati.",
        },
        { status: 502 }
      )
    }

    const periodEndDate = new Date(periodEndSec * 1000)
    effectiveAtIso = periodEndDate.toISOString()

    stripeScheduleId = extractScheduleId(stripeSub.schedule)
    if (!stripeScheduleId) {
      try {
        const createSchedBody = new URLSearchParams({
          from_subscription: activeSub.stripe_subscription_id,
        })
        const createSchedRes = await fetch(
          "https://api.stripe.com/v1/subscription_schedules",
          {
            method: "POST",
            headers: {
              authorization: `Bearer ${stripeSecret}`,
              "content-type": "application/x-www-form-urlencoded",
            },
            body: createSchedBody.toString(),
            signal: AbortSignal.timeout(8000),
          }
        )
        if (!createSchedRes.ok) {
          return NextResponse.json(
            {
              error:
                "Ustvarjanje urnika za znižanje paketa v sistemu Stripe ni uspelo.",
            },
            { status: 502 }
          )
        }
        const createdSched = (await createSchedRes.json()) as { id?: string }
        stripeScheduleId = createdSched.id ?? null
      } catch {
        return NextResponse.json(
          {
            error:
              "Ustvarjanje urnika za znižanje paketa v sistemu Stripe ni uspelo.",
          },
          { status: 502 }
        )
      }
    }

    if (!stripeScheduleId) {
      return NextResponse.json(
        { error: "Stripe ni vrnil identifikatorja urnika naročnine." },
        { status: 502 }
      )
    }

    const schedUpdateBody = new URLSearchParams({
      end_behavior: "release",
      "phases[0][start_date]": String(periodStartSec),
      "phases[0][end_date]": String(periodEndSec),
      "phases[0][items][0][price]": currentPriceId,
      "phases[0][items][0][quantity]": "1",
      "phases[1][start_date]": String(periodEndSec),
      "phases[1][iterations]": "1",
      "phases[1][proration_behavior]": "none",
      "phases[1][items][0][price_data][currency]": "eur",
      "phases[1][items][0][price_data][unit_amount]": String(
        targetSpec.amountCents
      ),
      "phases[1][items][0][price_data][recurring][interval]":
        targetSpec.stripeInterval,
      "phases[1][items][0][price_data][product]": productId,
      "metadata[pending_sku]": targetSkuRaw,
      "metadata[change_type]": "downgrade",
    })

    try {
      const schedRes = await fetch(
        `https://api.stripe.com/v1/subscription_schedules/${encodeURIComponent(stripeScheduleId)}`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${stripeSecret}`,
            "content-type": "application/x-www-form-urlencoded",
          },
          body: schedUpdateBody.toString(),
          signal: AbortSignal.timeout(10000),
        }
      )
      if (!schedRes.ok) {
        return NextResponse.json(
          { error: "Zakazanje znižanja paketa v sistemu Stripe ni uspelo." },
          { status: 502 }
        )
      }
    } catch {
      return NextResponse.json(
        { error: "Zakazanje znižanja paketa v sistemu Stripe ni uspelo." },
        { status: 502 }
      )
    }

    // Best-effort metadata mirror on the subscription itself for visibility.
    try {
      const metaBody = new URLSearchParams({
        "metadata[pending_sku]": targetSkuRaw,
        "metadata[change_type]": "downgrade",
      })
      await fetch(`https://api.stripe.com/v1/subscriptions/${encodedSubId}`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${stripeSecret}`,
          "content-type": "application/x-www-form-urlencoded",
        },
        body: metaBody.toString(),
        signal: AbortSignal.timeout(8000),
      })
    } catch {
      // Non-fatal: the Subscription Schedule is the source of truth.
    }
  }

  await client.query(
    `UPDATE ops.subscription
     SET pending_sku = $2,
         scheduled_change_at = COALESCE($3::timestamptz, current_period_end),
         updated_at = now()
     WHERE stripe_subscription_id = $1`,
    [activeSub.stripe_subscription_id, targetSkuRaw, effectiveAtIso]
  )

  const scheduledMessage =
    changeReason === "tier_upgrade_cycle_switch"
      ? "Sprememba paketa / obračunskega obdobja stopi v veljavo ob koncu trenutnega obdobja (brez vračil / dobropisov)."
      : "Znižanje paketa stopi v veljavo ob koncu trenutnega obračunskega obdobja (brez vračil / dobropisov)."

  const downgradeRecipient = session.user.email?.trim()
  if (downgradeRecipient) {
    try {
      const appUrl =
        process.env.APP_PUBLIC_URL?.trim() || "https://geopodatki.si"
      const dateFmt = new Intl.DateTimeFormat("sl-SI", {
        timeZone: "Europe/Ljubljana",
        day: "numeric",
        month: "long",
        year: "numeric",
      })
      const accessUntilSl = effectiveAtIso
        ? dateFmt.format(new Date(effectiveAtIso))
        : "ob koncu trenutnega obračunskega obdobja"
      const currentSpec = getPlanChangeSpec(currentSku)
      await enqueueEmailJob(
        client as unknown as MinimalPgQueryClient,
        {
          to: downgradeRecipient,
          replyTo: "podpora@geopodatki.si",
          templatePayload: {
            template: "subscription_canceled",
            tierLabelSl: currentSpec?.nameSl ?? currentSku,
            accessUntilSl,
            accountUrl: `${appUrl}/racun`,
          },
        },
        `sub-downgrade:${activeSub.stripe_subscription_id}:${targetSkuRaw}:${effectiveAtIso ?? "period-end"}`
      )
    } catch (err) {
      console.warn("[subscription/change] downgrade email enqueue failed", {
        error: err instanceof Error ? err.message : String(err),
      })
    }
  }

  return NextResponse.json({
    ok: true,
    changeType: "downgrade",
    changeReason,
    immediate: false,
    currentSku,
    pendingSku: targetSkuRaw,
    effectiveAt: effectiveAtIso,
    scheduleId: stripeScheduleId,
    message: scheduledMessage,
  })
}
