import {
  evaluateCommandApproval,
  executeModOpsCommand,
  markOrderPaid,
  runInPaymentTransaction,
  type PaymentPoolLike,
} from "@itservant/mod-ops"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { getOpsSqlExecutor } from "@/lib/ops-db"
import { authErrorResponse, verifySameOrigin } from "@/lib/ops-request"

const OrderPostSchema = z.union([
  z.object({
    action: z.literal("mark_bank_paid").optional(),
    orderId: z.string().uuid(),
    expectedAmountCents: z.number().int().positive(),
    bankReference: z.string().trim().min(1).max(200),
  }),
  z.object({
    action: z.literal("attach_billing"),
    orderId: z.string().uuid(),
    billingCompanyId: z.string().uuid().nullable(),
  }),
  z.object({
    action: z.literal("void_and_reissue"),
    orderId: z.string().uuid(),
    reason: z.string().trim().min(3).max(500),
    newBillingCompanyId: z.string().uuid().nullable().optional(),
  }),
])

export async function GET(req: NextRequest) {
  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
  }

  const sp = req.nextUrl.searchParams
  const modeParam = sp.get("mode")?.trim().toLowerCase()
  const includeTest =
    modeParam === "all" ||
    modeParam === "test" ||
    sp.get("include_test") === "true"
  const search = sp.get("search")?.trim() ?? ""
  const statusFilter = sp.get("status")?.trim() ?? ""
  const paymentMethodFilter = sp.get("paymentMethod")?.trim() ?? ""
  const rawLimit = Number(sp.get("limit") ?? 50)
  const limit = Number.isFinite(rawLimit)
    ? Math.min(200, Math.max(1, Math.trunc(rawLimit)))
    : 50
  const rawOffset = Number(sp.get("offset") ?? 0)
  const offset = Number.isFinite(rawOffset)
    ? Math.max(0, Math.trunc(rawOffset))
    : 0
  const hasExtendedFilters =
    Boolean(search) ||
    (Boolean(statusFilter) && statusFilter !== "all") ||
    (Boolean(paymentMethodFilter) && paymentMethodFilter !== "all") ||
    modeParam === "test" ||
    sp.has("limit") ||
    sp.has("offset")

  const sql = getOpsSqlExecutor()
  if (!sql) {
    return NextResponse.json({
      orders: [],
      totalCount: 0,
      totalOrdersCount: 0,
      limit,
      offset,
      summary: {
        paidProdCount: 0,
        pendingSepaCount: 0,
        refundedCount: 0,
        activeSubsCount: 0,
        pastDueSubsCount: 0,
      },
      ytdEur: 0,
      vatThresholdEur: 60_000,
      alertPct: 80,
      alertTriggered: false,
      criticalAlertTriggered: false,
      includeTest,
    })
  }

  let ordersRes: { rows: Record<string, unknown>[] }
  let totalCount: number

  if (!hasExtendedFilters) {
    ordersRes = await sql.query(
      `SELECT o.order_id,
              o.tax_regime,
              o.payment_method,
              o.payment_state,
              o.subscription_status,
              o.revolut_tx_id,
              o.paid_at,
              o.proforma_status,
              o.billing_company_id,
              o.billing_snapshot_json,
              COALESCE(o.is_test_mode, false) AS is_test_mode,
              o.parent_order_id,
              o.created_at,
              o.acquisition->>'buyerEmail' AS buyer_email,
              COALESCE(p.sku, pv.sku, o.price_version_id::text) AS sku,
              COALESCE(o.amount_charged_cents, ROUND(pv.amount * 100)::int, 0) AS unit_amount_cents,
              ao.status AS minimax_status,
              ao.invoice_number AS minimax_invoice_number,
              ao.minimax_external_id AS minimax_external_id,
              c.legal_name AS billing_company_name,
              c.tax_number AS billing_company_tax_number,
              cn.credit_note_job_status,
              cn.credit_note_attempts,
              cn.credit_note_max_attempts,
              cn.credit_note_last_error
       FROM ops.order_ext o
       LEFT JOIN pricing.price_version pv ON pv.id = o.price_version_id
       LEFT JOIN pricing.product p ON p.sku = pv.sku
       LEFT JOIN ops.accounting_outbox ao ON ao.order_id = o.order_id
       LEFT JOIN ops.company c ON c.id = o.billing_company_id
       LEFT JOIN LATERAL (
         SELECT
           CASE
             WHEN jq.locked_until IS NOT NULL AND jq.locked_until > now() THEN 'processing'
             WHEN jq.attempts >= jq.max_attempts THEN 'dead_letter'
             WHEN jq.last_error IS NOT NULL THEN 'retrying'
             ELSE 'queued'
           END AS credit_note_job_status,
           jq.attempts AS credit_note_attempts,
           jq.max_attempts AS credit_note_max_attempts,
           jq.last_error AS credit_note_last_error
         FROM core.job_queue jq
         WHERE jq.queue = 'accounting.issue_credit_note'
           AND jq.payload->>'orderId' = o.order_id::text
         ORDER BY jq.created_at DESC
         LIMIT 1
       ) cn ON o.payment_state IN ('refunded', 'partially_refunded', 'disputed')
       WHERE ($1::boolean OR COALESCE(o.is_test_mode, false) = false)
       ORDER BY o.created_at DESC
       LIMIT 60`,
      [includeTest]
    )
    totalCount = ordersRes.rows.length
  } else {
    const whereClauses: string[] = []
    const params: unknown[] = []
    const addParam = (val: unknown) => {
      params.push(val)

      return `$${String(params.length)}`
    }

    if (modeParam === "test") {
      whereClauses.push("COALESCE(o.is_test_mode, false) = true")
    } else if (!includeTest) {
      whereClauses.push("COALESCE(o.is_test_mode, false) = false")
    }
    if (statusFilter && statusFilter !== "all") {
      whereClauses.push(`o.payment_state = ${addParam(statusFilter)}`)
    }
    if (paymentMethodFilter && paymentMethodFilter !== "all") {
      if (paymentMethodFilter === "promo_100") {
        whereClauses.push(
          `(o.payment_method = 'promo_100' OR (o.promo_code IS NOT NULL AND COALESCE(o.amount_charged_cents, 0) = 0))`
        )
      } else {
        whereClauses.push(`o.payment_method = ${addParam(paymentMethodFilter)}`)
      }
    }
    if (search) {
      const p = addParam(`%${search}%`)
      whereClauses.push(
        `(o.order_id::text ILIKE ${p}
          OR COALESCE(o.acquisition->>'buyerEmail', '') ILIKE ${p}
          OR COALESCE(c.legal_name, '') ILIKE ${p}
          OR COALESCE(o.revolut_tx_id, '') ILIKE ${p}
          OR COALESCE(ao.invoice_number, '') ILIKE ${p}
          OR ('SI00 ' || UPPER(LEFT(o.order_id::text, 8))) ILIKE ${p})`
      )
    }

    const whereSql =
      whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : ""
    const limitPh = `$${String(params.length + 1)}`
    const offsetPh = `$${String(params.length + 2)}`

    const [pagedRes, countRes] = await Promise.all([
      sql.query(
        `SELECT o.order_id,
                o.tax_regime,
                o.payment_method,
                o.payment_state,
                o.subscription_status,
                o.revolut_tx_id,
                o.paid_at,
                o.proforma_status,
                o.billing_company_id,
                o.billing_snapshot_json,
                COALESCE(o.is_test_mode, false) AS is_test_mode,
                o.parent_order_id,
                o.created_at,
                o.acquisition->>'buyerEmail' AS buyer_email,
                COALESCE(p.sku, pv.sku, o.price_version_id::text) AS sku,
                COALESCE(o.amount_charged_cents, ROUND(pv.amount * 100)::int, 0) AS unit_amount_cents,
                ao.status AS minimax_status,
                ao.invoice_number AS minimax_invoice_number,
                ao.minimax_external_id AS minimax_external_id,
                c.legal_name AS billing_company_name,
                c.tax_number AS billing_company_tax_number,
                cn.credit_note_job_status,
                cn.credit_note_attempts,
                cn.credit_note_max_attempts,
                cn.credit_note_last_error
         FROM ops.order_ext o
         LEFT JOIN pricing.price_version pv ON pv.id = o.price_version_id
         LEFT JOIN pricing.product p ON p.sku = pv.sku
         LEFT JOIN ops.accounting_outbox ao ON ao.order_id = o.order_id
         LEFT JOIN ops.company c ON c.id = o.billing_company_id
         LEFT JOIN LATERAL (
           SELECT
             CASE
               WHEN jq.locked_until IS NOT NULL AND jq.locked_until > now() THEN 'processing'
               WHEN jq.attempts >= jq.max_attempts THEN 'dead_letter'
               WHEN jq.last_error IS NOT NULL THEN 'retrying'
               ELSE 'queued'
             END AS credit_note_job_status,
             jq.attempts AS credit_note_attempts,
             jq.max_attempts AS credit_note_max_attempts,
             jq.last_error AS credit_note_last_error
           FROM core.job_queue jq
           WHERE jq.queue = 'accounting.issue_credit_note'
             AND jq.payload->>'orderId' = o.order_id::text
           ORDER BY jq.created_at DESC
           LIMIT 1
         ) cn ON o.payment_state IN ('refunded', 'partially_refunded', 'disputed')
         ${whereSql}
         ORDER BY o.created_at DESC
         LIMIT ${limitPh} OFFSET ${offsetPh}`,
        [...params, limit, offset]
      ),
      sql.query<{ total: string | number }>(
        `SELECT COUNT(*)::int AS total
         FROM ops.order_ext o
         LEFT JOIN ops.accounting_outbox ao ON ao.order_id = o.order_id
         LEFT JOIN ops.company c ON c.id = o.billing_company_id
         ${whereSql}`,
        params
      ),
    ])
    ordersRes = pagedRes
    totalCount = Number(countRes.rows[0]?.total ?? pagedRes.rows.length)
  }

  const [ytdRes, policyRes, summaryRes] = await Promise.all([
    (async () => {
      try {
        return await sql.query<{ ytd_eur: string | number }>(
          `SELECT COALESCE(ytd_eur, 0) AS ytd_eur
           FROM ops.revenue_ytd
           LIMIT 1`
        )
      } catch {
        try {
          return await sql.query<{ ytd_eur: string | number }>(
            `SELECT COALESCE(SUM(COALESCE(o.amount_charged_cents, ROUND(pv.amount * 100)::int)), 0)::numeric / 100.0 AS ytd_eur
             FROM ops.order_ext o
             LEFT JOIN pricing.price_version pv ON pv.id = o.price_version_id
             WHERE o.payment_state = 'paid'
               AND COALESCE(o.is_test_mode, false) = false
               AND COALESCE(o.paid_at, o.created_at) >= date_trunc('year', now() AT TIME ZONE 'Europe/Ljubljana')
               AND COALESCE(o.paid_at, o.created_at) < date_trunc('year', now() AT TIME ZONE 'Europe/Ljubljana') + interval '1 year'`
          )
        } catch {
          return { rows: [] }
        }
      }
    })(),
    sql.query<{ key: string; value: number }>(
      `SELECT key, (value::text)::numeric AS value
       FROM ops.policy
       WHERE key IN ('vat_threshold_eur', 'vat_threshold_alert_pct')`
    ),
    sql.query<{
      paid_prod_count: string | number
      pending_sepa_count: string | number
      refunded_count: string | number
      active_subs_count: string | number
      past_due_subs_count: string | number
      prod_pending_sepa_count?: string | number
      prod_refunded_count?: string | number
      prod_active_subs_count?: string | number
      prod_past_due_subs_count?: string | number
      test_paid_count?: string | number
      test_pending_sepa_count?: string | number
      test_refunded_count?: string | number
      test_active_subs_count?: string | number
      test_past_due_subs_count?: string | number
    }>(
      `SELECT COUNT(*) FILTER (WHERE COALESCE(is_test_mode, false) = false AND payment_state = 'paid')::int AS paid_prod_count,
              COUNT(*) FILTER (WHERE payment_method = 'bank_transfer' AND payment_state = 'awaiting_bank_transfer')::int AS pending_sepa_count,
              COUNT(*) FILTER (WHERE payment_state = 'refunded')::int AS refunded_count,
              COUNT(*) FILTER (WHERE subscription_status = 'active')::int AS active_subs_count,
              COUNT(*) FILTER (WHERE subscription_status = 'past_due')::int AS past_due_subs_count,
              COUNT(*) FILTER (WHERE COALESCE(is_test_mode, false) = false AND payment_method = 'bank_transfer' AND payment_state = 'awaiting_bank_transfer')::int AS prod_pending_sepa_count,
              COUNT(*) FILTER (WHERE COALESCE(is_test_mode, false) = false AND payment_state = 'refunded')::int AS prod_refunded_count,
              COUNT(*) FILTER (WHERE COALESCE(is_test_mode, false) = false AND subscription_status = 'active')::int AS prod_active_subs_count,
              COUNT(*) FILTER (WHERE COALESCE(is_test_mode, false) = false AND subscription_status = 'past_due')::int AS prod_past_due_subs_count,
              COUNT(*) FILTER (WHERE COALESCE(is_test_mode, false) = true AND payment_state = 'paid')::int AS test_paid_count,
              COUNT(*) FILTER (WHERE COALESCE(is_test_mode, false) = true AND payment_method = 'bank_transfer' AND payment_state = 'awaiting_bank_transfer')::int AS test_pending_sepa_count,
              COUNT(*) FILTER (WHERE COALESCE(is_test_mode, false) = true AND payment_state = 'refunded')::int AS test_refunded_count,
              COUNT(*) FILTER (WHERE COALESCE(is_test_mode, false) = true AND subscription_status = 'active')::int AS test_active_subs_count,
              COUNT(*) FILTER (WHERE COALESCE(is_test_mode, false) = true AND subscription_status = 'past_due')::int AS test_past_due_subs_count
       FROM ops.order_ext`
    ),
  ])

  const ytdEur = Number(ytdRes.rows[0]?.ytd_eur ?? 0)
  const threshold = Number(
    policyRes.rows.find((p) => p.key === "vat_threshold_eur")?.value ?? 60_000
  )
  const alertPct = Number(
    policyRes.rows.find((p) => p.key === "vat_threshold_alert_pct")?.value ?? 80
  )
  const pctUsed = threshold > 0 ? (ytdEur / threshold) * 100 : 0
  const thresholdLevel: "none" | "48k" | "54k" | "60k" | "66k" =
    ytdEur >= 66_000
      ? "66k"
      : ytdEur >= 60_000
        ? "60k"
        : ytdEur >= 54_000
          ? "54k"
          : ytdEur >= 48_000
            ? "48k"
            : "none"

  const summaryRow = summaryRes.rows[0]
  const summary = {
    paidProdCount: Number(summaryRow?.paid_prod_count ?? 0),
    pendingSepaCount: Number(summaryRow?.pending_sepa_count ?? 0),
    refundedCount: Number(summaryRow?.refunded_count ?? 0),
    activeSubsCount: Number(summaryRow?.active_subs_count ?? 0),
    pastDueSubsCount: Number(summaryRow?.past_due_subs_count ?? 0),
  }
  const prodSummary = {
    paidProdCount: Number(summaryRow?.paid_prod_count ?? 0),
    pendingSepaCount: Number(summaryRow?.prod_pending_sepa_count ?? 0),
    refundedCount: Number(summaryRow?.prod_refunded_count ?? 0),
    activeSubsCount: Number(summaryRow?.prod_active_subs_count ?? 0),
    pastDueSubsCount: Number(summaryRow?.prod_past_due_subs_count ?? 0),
  }
  const testSummary = {
    paidProdCount: Number(summaryRow?.test_paid_count ?? 0),
    pendingSepaCount: Number(summaryRow?.test_pending_sepa_count ?? 0),
    refundedCount: Number(summaryRow?.test_refunded_count ?? 0),
    activeSubsCount: Number(summaryRow?.test_active_subs_count ?? 0),
    pastDueSubsCount: Number(summaryRow?.test_past_due_subs_count ?? 0),
  }
  const scopedSummary =
    modeParam === "test"
      ? testSummary
      : modeParam === "all"
        ? summary
        : prodSummary

  return NextResponse.json({
    orders: ordersRes.rows,
    totalCount,
    totalOrdersCount: totalCount,
    limit,
    offset,
    summary,
    prodSummary,
    testSummary,
    scopedSummary,
    ytdEur,
    vatThresholdEur: threshold,
    alertPct,
    thresholdLevel,
    alertTriggered: pctUsed >= alertPct || ytdEur >= 48_000,
    criticalAlertTriggered: pctUsed >= 90 || ytdEur >= 54_000,
    includeTest,
  })
}

const OrderPatchSchema = z.object({
  orderId: z.string().uuid(),
  action: z.enum(["mark_paid"]).optional().default("mark_paid"),
  expectedAmountCents: z.number().int().positive(),
  bankReference: z.string().trim().min(1).max(200),
})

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
      { error: "DATABASE_URL_APP is not configured" },
      { status: 503 }
    )
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Neveljaven JSON" }, { status: 400 })
  }

  const parsed = OrderPatchSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Neveljavni podatki naročila" },
      { status: 400 }
    )
  }

  const { orderId, expectedAmountCents, bankReference } = parsed.data
  const actorId = auth.actor ?? "operator"

  const existingRes = await sql.query<{
    order_id: string
    payment_method: string
    payment_state: string
    unit_amount_cents: number | string
  }>(
    `SELECT o.order_id,
            o.payment_method,
            o.payment_state,
            COALESCE(o.amount_charged_cents, ROUND(pv.amount * 100)::int, 0) AS unit_amount_cents
     FROM ops.order_ext o
     LEFT JOIN pricing.price_version pv ON pv.id = o.price_version_id
     WHERE o.order_id = $1
     LIMIT 1`,
    [orderId]
  )
  const existing = existingRes.rows[0]
  if (!existing) {
    return NextResponse.json({ error: "Naročilo ni najdeno" }, { status: 404 })
  }
  if (
    existing.payment_method !== "bank_transfer" ||
    (existing.payment_state !== "awaiting_bank_transfer" &&
      existing.payment_state !== "expired_unpaid")
  ) {
    return NextResponse.json(
      {
        error:
          "Ročna potrditev je dovoljena samo za neplačana SEPA naročila (awaiting_bank_transfer / expired_unpaid).",
      },
      { status: 409 }
    )
  }
  if (Number(existing.unit_amount_cents) !== expectedAmountCents) {
    return NextResponse.json(
      { error: "Znesek plačila se ne ujema z zneskom naročila." },
      { status: 409 }
    )
  }

  const markResult = await runInPaymentTransaction(
    sql as unknown as PaymentPoolLike,
    (tx) =>
      markOrderPaid(tx, orderId, {
        kind: "manual",
        operator: actorId,
        expectedAmountCents,
        bankReference,
      })
  )

  if (!markResult.transitioned || !markResult.order) {
    return NextResponse.json(
      { error: "Naročila ni bilo mogoče potrditi (stanje se je spremenilo)." },
      { status: 409 }
    )
  }

  try {
    await sql.query(
      `INSERT INTO ops.payment_audit (actor, action, order_id, payload)
       VALUES ($1, 'manual_mark_paid', $2, $3::jsonb)`,
      [actorId, orderId, JSON.stringify({ expectedAmountCents, bankReference })]
    )
  } catch {
    // Non-fatal if payment_audit migration is pending
  }

  await executeModOpsCommand(sql, {
    commandName: "order.mark_bank_paid",
    idempotencyKey: `mark-paid:${orderId}`,
    actorId,
    actorRole: "Operator",
    payload: {
      orderId,
      paymentMethod: markResult.order.payment_method,
      expectedAmountCents,
      bankReference,
      manualMarkPaid: true,
    },
  })

  return NextResponse.json({ ok: true, orderId, paymentState: "paid" })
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
      { error: "DATABASE_URL_APP is not configured" },
      { status: 503 }
    )
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Neveljaven JSON" }, { status: 400 })
  }

  const parsed = OrderPostSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Neveljavni podatki naročila", issues: parsed.error.issues },
      { status: 400 }
    )
  }

  const actorId = auth.actor ?? "operator"
  const data = parsed.data

  if (!("action" in data) || !data.action || data.action === "mark_bank_paid") {
    const { orderId, expectedAmountCents, bankReference } = data
    const existingRes = await sql.query<{
      order_id: string
      payment_method: string
      payment_state: string
      unit_amount_cents: number | string
    }>(
      `SELECT o.order_id,
              o.payment_method,
              o.payment_state,
              COALESCE(o.amount_charged_cents, ROUND(pv.amount * 100)::int, 0) AS unit_amount_cents
       FROM ops.order_ext o
       LEFT JOIN pricing.price_version pv ON pv.id = o.price_version_id
       WHERE o.order_id = $1
       LIMIT 1`,
      [orderId]
    )
    const existing = existingRes.rows[0]
    if (!existing) {
      return NextResponse.json(
        { error: "SEPA naročilo ni najdeno" },
        { status: 404 }
      )
    }
    if (
      existing.payment_method !== "bank_transfer" ||
      (existing.payment_state !== "awaiting_bank_transfer" &&
        existing.payment_state !== "expired_unpaid")
    ) {
      return NextResponse.json(
        {
          error:
            "Ročna potrditev je dovoljena samo za neplačana SEPA naročila.",
        },
        { status: 409 }
      )
    }
    if (Number(existing.unit_amount_cents) !== expectedAmountCents) {
      return NextResponse.json(
        { error: "Znesek plačila se ne ujema z zneskom naročila." },
        { status: 409 }
      )
    }

    const markResult = await runInPaymentTransaction(
      sql as unknown as PaymentPoolLike,
      (tx) =>
        markOrderPaid(tx, orderId, {
          kind: "manual",
          operator: actorId,
          expectedAmountCents,
          bankReference,
        })
    )
    if (!markResult.transitioned) {
      return NextResponse.json(
        { error: "SEPA naročila ni bilo mogoče potrditi." },
        { status: 409 }
      )
    }

    try {
      await sql.query(
        `INSERT INTO ops.payment_audit (actor, action, order_id, payload)
         VALUES ($1, 'manual_mark_paid', $2, $3::jsonb)`,
        [
          actorId,
          orderId,
          JSON.stringify({ expectedAmountCents, bankReference }),
        ]
      )
    } catch {
      // Non-fatal if payment_audit migration is pending
    }

    const cmd = await executeModOpsCommand(sql, {
      commandName: "order.mark_bank_paid",
      idempotencyKey: `bank-paid:${orderId}`,
      actorId,
      actorRole: "Operator",
      payload: { orderId, expectedAmountCents, bankReference },
    })

    return NextResponse.json(cmd)
  }

  if (data.action === "attach_billing") {
    const ordRes = await sql.query<{
      order_id: string
      paid_at: string | null
      proforma_status: string | null
      acquisition: Record<string, unknown> | null
    }>(
      `SELECT order_id, paid_at, proforma_status, acquisition
       FROM ops.order_ext
       WHERE order_id = $1
       LIMIT 1`,
      [data.orderId]
    )

    const order = ordRes.rows[0]
    if (!order) {
      return NextResponse.json(
        { error: "Naročilo ni najdeno" },
        { status: 404 }
      )
    }

    if (order.paid_at !== null || order.proforma_status === "paid") {
      return NextResponse.json(
        {
          error:
            "Plačanega oziroma izdanega računa ni mogoče neposredno spreminjati. Uporabite Storno / Dobropis in ponovno izdajo.",
        },
        { status: 409 }
      )
    }

    let snapshot: Record<string, unknown> | null = null
    if (data.billingCompanyId) {
      const compRes = await sql.query<{
        id: string
        legal_name: string
        tax_number: string | null
        registration_number: string | null
        is_vat_payer: boolean
        street: string | null
        postal_code: string | null
        city: string | null
        country_code: string | null
      }>(
        `SELECT id, legal_name, tax_number, registration_number,
                is_vat_payer, street, postal_code, city, country_code
         FROM ops.company
         WHERE id = $1
         LIMIT 1`,
        [data.billingCompanyId]
      )
      const comp = compRes.rows[0]
      if (!comp) {
        return NextResponse.json(
          { error: "Izbrano podjetje ni najdeno" },
          { status: 404 }
        )
      }
      snapshot = {
        companyId: comp.id,
        legalName: comp.legal_name,
        taxNumber: comp.tax_number,
        taxId: comp.tax_number,
        registrationNo: comp.registration_number,
        isVatPayer: comp.is_vat_payer,
        address: [comp.street, comp.postal_code, comp.city]
          .filter(Boolean)
          .join(", "),
        countryCode: comp.country_code ?? "SI",
        email:
          typeof order.acquisition?.buyerEmail === "string"
            ? order.acquisition.buyerEmail
            : null,
      }
    }

    await sql.query(
      `UPDATE ops.order_ext
       SET billing_company_id = $2,
           billing_snapshot_json = $3::jsonb
       WHERE order_id = $1`,
      [
        data.orderId,
        data.billingCompanyId,
        snapshot ? JSON.stringify(snapshot) : null,
      ]
    )

    const cmd = await executeModOpsCommand(sql, {
      commandName: "company.verify",
      idempotencyKey: `attach-billing:${data.orderId}:${String(Date.now())}`,
      actorId,
      actorRole: "Operator",
      payload: {
        action: "attach_billing",
        orderId: data.orderId,
        billingCompanyId: data.billingCompanyId,
        snapshot,
      },
    })

    return NextResponse.json({ ok: true, ...cmd, snapshot })
  }

  // action === "void_and_reissue"
  if (data.action !== "void_and_reissue") {
    return NextResponse.json({ error: "Neveljavna akcija" }, { status: 400 })
  }

  const ordRes = await sql.query<{
    order_id: string
    paid_at: string | null
    payment_state: string
    is_test_mode: boolean
    billing_company_id: string | null
    unit_amount_cents: number | string
  }>(
    `SELECT o.order_id, o.paid_at, o.payment_state, COALESCE(o.is_test_mode, false) AS is_test_mode,
            o.billing_company_id,
            COALESCE(o.amount_charged_cents, ROUND(pv.amount * 100)::int, 0) AS unit_amount_cents
     FROM ops.order_ext o
     LEFT JOIN pricing.price_version pv ON pv.id = o.price_version_id
     WHERE o.order_id = $1
     LIMIT 1`,
    [data.orderId]
  )

  const order = ordRes.rows[0]
  if (!order) {
    return NextResponse.json({ error: "Naročilo ni najdeno" }, { status: 404 })
  }

  if (order.paid_at === null && order.payment_state !== "paid") {
    return NextResponse.json(
      {
        error:
          "Storno / Dobropis je mogoč samo za že plačana naročila oziroma izdane račune.",
      },
      { status: 409 }
    )
  }

  const policyRes = await sql.query<{ value: unknown }>(
    `SELECT value FROM ops.policy WHERE key = 'require_second_approver' LIMIT 1`
  )
  const requireSecondApprover = policyRes.rows[0]?.value === true

  const approval = evaluateCommandApproval({
    commandActorId: actorId,
    approverId: actorId,
    requireSecondApprover,
    reason: data.reason,
  })

  const cmd = await executeModOpsCommand(sql, {
    commandName: "invoice.void_and_credit",
    idempotencyKey: `void-reissue:${data.orderId}:${String(Date.now())}`,
    actorId,
    actorRole: "Approver",
    payload: {
      orderId: data.orderId,
      reason: data.reason,
      operation: "copytocreditnote_and_reissue",
      newBillingCompanyId: data.newBillingCompanyId ?? null,
      approval,
    },
  })

  await sql.query(
    `INSERT INTO ops.command_approval (command_id, approver_id, self_approved, decision, reason)
     VALUES ($1, $2, $3, 'approved', $4)
     ON CONFLICT (command_id, approver_id) DO NOTHING`,
    [cmd.commandId, actorId, approval.selfApproved, approval.reason]
  )

  await sql.query(
    `UPDATE ops.order_ext
     SET payment_state = 'refunded'
     WHERE order_id = $1`,
    [data.orderId]
  )

  await sql.query(
    `INSERT INTO core.job_queue (queue, dedupe_key, payload, run_at, max_attempts)
     VALUES ('accounting.issue_credit_note', $1, $2::jsonb, now(), 5)
     ON CONFLICT (queue, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`,
    [
      `accounting.issue_credit_note:admin:${data.orderId}:${cmd.commandId}`,
      JSON.stringify({
        orderId: data.orderId,
        refundAmountCents: Number(order.unit_amount_cents ?? 0),
        isFullRefund: true,
        reason: data.reason,
        commandId: cmd.commandId,
        newBillingCompanyId: data.newBillingCompanyId ?? null,
      }),
    ]
  )

  return NextResponse.json({
    ok: true,
    ...cmd,
    approval,
    creditNoteQueued: true,
    reissueCompanyId: data.newBillingCompanyId ?? null,
  })
}
