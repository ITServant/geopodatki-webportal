export interface PaymentSqlClient {
  query: <T = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[]
  ) => Promise<{ rows: T[] }>
}

export type PaymentEvidence =
  | {
      kind: "stripe_session"
      sessionId: string
      paymentIntentId: string | null
      customerId?: string | null
      customerEmail?: string | null
      subscriptionId?: string | null
      amountCents: number
      currency?: string
      livemode: boolean
      metadataOrderId: string | null | undefined
      eventCreated?: number
    }
  | {
      kind: "revolut_tx"
      txId: string
      amountCents: number
      reference: string
      bookedAt?: string
    }
  | {
      kind: "manual"
      operator: string
      expectedAmountCents: number
      bankReference: string
      reason?: string
    }

export interface MarkedOrderRow {
  order_id: string
  user_id: string | null
  company_id: string | null
  parcel_eid: string | null
  payment_method: string
  payment_state: string
  stripe_session_id: string | null
  email_sent_at: string | null
  is_test_mode: boolean | null
  amount_charged_cents: number | null
  unit_amount_cents: number | string | null
  buyer_email: string | null
  sku: string | null
  promo_code_id?: string | null
}

export type MarkOrderPaidFailureReason =
  | "NOT_FOUND"
  | "ALREADY_PAID"
  | "INVALID_STATE"
  | "AMOUNT_MISMATCH"
  | "CURRENCY_MISMATCH"
  | "LIVEMODE_MISMATCH"
  | "ORDER_ID_MISMATCH"
  | "DUPLICATE_EXTERNAL_PAYMENT"

export interface MarkOrderPaidResult {
  transitioned: boolean
  reason?: MarkOrderPaidFailureReason
  order: MarkedOrderRow | null
}

const ALLOWED_UNPAID_STATES = new Set([
  "pending",
  "awaiting_bank_transfer",
  "expired_unpaid",
])

const CREDIT_PACK_SKUS = new Set([
  "pack_5",
  "pack_10",
  "credit_pack_10",
  "credit_pack_25",
  "credit_pack_50",
])

const B2B_SUBSCRIPTION_SKUS = new Set([
  "b2b_pro_monthly",
  "b2b_pro_annual",
  "b2b_pro_prepaid_6m",
  "b2b_pro_plus_monthly",
  "b2b_pro_plus_annual",
  "b2b_studio_monthly",
  "b2b_studio_annual",
])

function getEvidenceExternalId(
  orderId: string,
  evidence: PaymentEvidence
): string {
  switch (evidence.kind) {
    case "stripe_session":
      return `stripe:${evidence.paymentIntentId ?? evidence.sessionId}`
    case "revolut_tx":
      return `revolut:${evidence.txId}`
    case "manual":
      return `manual:${orderId}:${evidence.bankReference}`
  }
}

function getEvidenceAmountCents(evidence: PaymentEvidence): number {
  if (evidence.kind === "manual") {
    return evidence.expectedAmountCents
  }

  return evidence.amountCents
}

/**
 * Single transactional state transition for marking an order `paid`.
 * Caller must invoke inside a PostgreSQL transaction (or via `runInPaymentTransaction`).
 */
export async function markOrderPaid(
  tx: PaymentSqlClient,
  orderId: string,
  evidence: PaymentEvidence
): Promise<MarkOrderPaidResult> {
  const lockedRes = await tx.query<MarkedOrderRow>(
    `SELECT o.order_id,
            o.user_id,
            o.company_id,
            o.parcel_eid,
            o.payment_method,
            o.payment_state,
            o.stripe_session_id,
            o.email_sent_at::text AS email_sent_at,
            COALESCE(o.is_test_mode, false) AS is_test_mode,
            o.amount_charged_cents,
            COALESCE(ROUND(pv.amount * 100)::int, 0) AS unit_amount_cents,
            o.acquisition->>'buyerEmail' AS buyer_email,
            pv.sku,
            o.promo_code_id
     FROM ops.order_ext o
     LEFT JOIN pricing.price_version pv ON pv.id = o.price_version_id
     WHERE o.order_id = $1
     FOR UPDATE OF o`,
    [orderId]
  )

  const order = lockedRes.rows[0] ?? null
  if (!order) {
    console.error("[markOrderPaid] rejected transition", {
      orderId,
      reason: "NOT_FOUND",
      kind: evidence.kind,
    })

    return { transitioned: false, reason: "NOT_FOUND", order: null }
  }

  if (order.payment_state === "paid") {
    return { transitioned: false, reason: "ALREADY_PAID", order }
  }

  if (!ALLOWED_UNPAID_STATES.has(order.payment_state)) {
    console.error("[markOrderPaid] rejected transition", {
      orderId,
      reason: "INVALID_STATE",
      kind: evidence.kind,
      paymentState: order.payment_state,
    })

    return { transitioned: false, reason: "INVALID_STATE", order }
  }

  const evidenceAmountCents = getEvidenceAmountCents(evidence)
  const expectedAmountCents = Number(
    order.amount_charged_cents ?? order.unit_amount_cents ?? 0
  )

  if (expectedAmountCents > 0 && evidenceAmountCents !== expectedAmountCents) {
    console.error("[markOrderPaid] rejected transition", {
      orderId,
      reason: "AMOUNT_MISMATCH",
      kind: evidence.kind,
      expectedAmountCents,
      evidenceAmountCents,
    })

    return { transitioned: false, reason: "AMOUNT_MISMATCH", order }
  }

  if (evidence.kind === "stripe_session") {
    if (evidence.metadataOrderId !== orderId) {
      console.error("[markOrderPaid] rejected transition", {
        orderId,
        reason: "ORDER_ID_MISMATCH",
        metadataOrderId: evidence.metadataOrderId ?? null,
      })

      return { transitioned: false, reason: "ORDER_ID_MISMATCH", order }
    }
    if (evidence.currency && evidence.currency.toLowerCase() !== "eur") {
      console.error("[markOrderPaid] rejected transition", {
        orderId,
        reason: "CURRENCY_MISMATCH",
        currency: evidence.currency,
      })

      return { transitioned: false, reason: "CURRENCY_MISMATCH", order }
    }
    const orderIsTestMode = Boolean(order.is_test_mode)
    if (evidence.livemode !== !orderIsTestMode) {
      console.error("[markOrderPaid] rejected transition", {
        orderId,
        reason: "LIVEMODE_MISMATCH",
        orderIsTestMode,
        evidenceLivemode: evidence.livemode,
      })

      return { transitioned: false, reason: "LIVEMODE_MISMATCH", order }
    }
  }

  const externalId = getEvidenceExternalId(orderId, evidence)
  const insertedEvent = await tx.query<{ id: number }>(
    `INSERT INTO ops.payment_event (order_id, kind, external_id, amount_cents, raw)
     VALUES ($1, $2, $3, $4, $5::jsonb)
     ON CONFLICT (external_id) DO NOTHING
     RETURNING id`,
    [
      orderId,
      evidence.kind,
      externalId,
      evidenceAmountCents,
      JSON.stringify(evidence),
    ]
  )

  if (insertedEvent.rows.length === 0) {
    console.error("[markOrderPaid] rejected transition", {
      orderId,
      reason: "DUPLICATE_EXTERNAL_PAYMENT",
      externalId,
    })

    return { transitioned: false, reason: "DUPLICATE_EXTERNAL_PAYMENT", order }
  }

  const stripeSessionId =
    evidence.kind === "stripe_session" ? evidence.sessionId : null
  const stripeCustomerId =
    evidence.kind === "stripe_session" ? (evidence.customerId ?? null) : null
  const stripeSubId =
    evidence.kind === "stripe_session"
      ? (evidence.subscriptionId ?? null)
      : null
  const stripePiId =
    evidence.kind === "stripe_session"
      ? (evidence.paymentIntentId ?? null)
      : null
  const stripeCustomerEmail =
    evidence.kind === "stripe_session"
      ? evidence.customerEmail?.trim().toLowerCase() || null
      : null
  const revolutTxId = evidence.kind === "revolut_tx" ? evidence.txId : null
  const isSubscriptionOrder =
    stripeSubId !== null || B2B_SUBSCRIPTION_SKUS.has(order.sku ?? "")

  const updatedRes = await tx.query<{ order_id: string }>(
    `UPDATE ops.order_ext
     SET payment_state = 'paid',
         paid_at = COALESCE(paid_at, now()),
         paid_via = $2,
         payment_evidence = $3::jsonb,
         proforma_status = CASE
           WHEN proforma_status IS NOT NULL AND proforma_status <> 'not_applicable'
             THEN 'paid'
           ELSE proforma_status
         END,
         stripe_session_id = COALESCE($4, stripe_session_id),
         stripe_customer_id = COALESCE($5, stripe_customer_id),
         stripe_subscription_id = COALESCE($6, stripe_subscription_id),
         stripe_payment_intent_id = COALESCE($7, stripe_payment_intent_id),
         revolut_tx_id = COALESCE($8, revolut_tx_id),
         buyer_email_normalized = COALESCE(buyer_email_normalized, NULLIF($9, '')),
         acquisition = CASE
           WHEN NULLIF($9, '') IS NOT NULL
             AND NULLIF(TRIM(COALESCE(acquisition->>'buyerEmail', '')), '') IS NULL
             THEN jsonb_set(COALESCE(acquisition, '{}'::jsonb), ARRAY['buyerEmail']::text[], to_jsonb($9::text), true)
           ELSE acquisition
         END,
         billing_snapshot_json = CASE
           WHEN NULLIF($9, '') IS NOT NULL
             AND NULLIF(TRIM(COALESCE(billing_snapshot_json->>'buyerEmail', '')), '') IS NULL
             THEN jsonb_set(COALESCE(billing_snapshot_json, '{}'::jsonb), ARRAY['buyerEmail']::text[], to_jsonb($9::text), true)
           ELSE billing_snapshot_json
         END,
         subscription_status = CASE
           WHEN $10::boolean THEN 'active'
           ELSE subscription_status
         END
     WHERE order_id = $1
       AND payment_state IN ('pending', 'awaiting_bank_transfer', 'expired_unpaid')
     RETURNING order_id`,
    [
      orderId,
      evidence.kind,
      JSON.stringify(evidence),
      stripeSessionId,
      stripeCustomerId,
      stripeSubId,
      stripePiId,
      revolutTxId,
      stripeCustomerEmail,
      isSubscriptionOrder,
    ]
  )

  if (updatedRes.rows.length === 0) {
    console.error("[markOrderPaid] rejected transition", {
      orderId,
      reason: "INVALID_STATE",
      paymentState: order.payment_state,
    })

    return { transitioned: false, reason: "INVALID_STATE", order }
  }

  // Consume promo code only once the order is actually paid (card/SEPA).
  if (order.promo_code_id) {
    try {
      await tx.query("SAVEPOINT promo_consume_sp")
      await tx.query(
        `UPDATE ops.promo_code
         SET used_count = used_count + 1
         WHERE id = $1
           AND (max_uses IS NULL OR used_count < max_uses)`,
        [order.promo_code_id]
      )
      await tx.query("RELEASE SAVEPOINT promo_consume_sp")
    } catch {
      try {
        await tx.query("ROLLBACK TO SAVEPOINT promo_consume_sp")
      } catch {
        // Ignore savepoint rollback error in mocked/non-PG clients
      }
    }
  }

  if (order.sku && CREDIT_PACK_SKUS.has(order.sku)) {
    await tx.query(
      `UPDATE ops.credit_pack_balance
       SET credits_remaining = credits_total,
           expires_at = COALESCE(expires_at, now() + interval '12 months')
       WHERE order_id = $1 AND credits_remaining = 0`,
      [orderId]
    )
  }

  if (order.user_id && order.sku) {
    await tx.query(
      `UPDATE ops.subscription
       SET stripe_subscription_id = COALESCE(stripe_subscription_id, $1),
           status = 'active',
           updated_at = now()
       WHERE id = (
         SELECT id
         FROM ops.subscription
         WHERE user_id = $2
           AND sku = $3
           AND status = 'incomplete'
           AND (stripe_subscription_id IS NULL OR stripe_subscription_id = $1)
         ORDER BY created_at DESC
         LIMIT 1
       )`,
      [stripeSubId, order.user_id, order.sku]
    )
  }

  // Bootstrap the owner row in ops.company_member when a B2B subscription is
  // activated so "Člani ekipe (X / Y sedežev)" renders immediately on /racun.
  if (
    order.company_id &&
    order.user_id &&
    order.sku &&
    B2B_SUBSCRIPTION_SKUS.has(order.sku)
  ) {
    try {
      await tx.query("SAVEPOINT owner_member_sp")
      await tx.query(
        `INSERT INTO ops.company_member (
           company_id, user_id, invited_email, role, status,
           invited_by, invited_at, accepted_at
         )
         VALUES ($1, $2, COALESCE($3, ''), 'owner', 'active', $2, now(), now())
         ON CONFLICT DO NOTHING`,
        [
          order.company_id,
          order.user_id,
          order.buyer_email?.toLowerCase() ?? null,
        ]
      )
      await tx.query("RELEASE SAVEPOINT owner_member_sp")
    } catch {
      try {
        await tx.query("ROLLBACK TO SAVEPOINT owner_member_sp")
      } catch {
        // Ignore savepoint rollback error in mocked/non-PG clients
      }
    }
  }

  const outboxPaymentMethod =
    order.payment_method === "bank_transfer" ? "bank_transfer" : "card"
  await tx.query(
    `INSERT INTO ops.accounting_outbox (
       order_id, idempotency_key, payment_method, tax_regime,
       amount_eur, revolut_tx_id, status, is_test_mode
     )
     VALUES ($1, $2, $3, 'non_vat', $4, $5, 'pending', $6)
     ON CONFLICT (idempotency_key) DO NOTHING`,
    [
      orderId,
      `invoice:${orderId}`,
      outboxPaymentMethod,
      (expectedAmountCents / 100).toFixed(2),
      revolutTxId,
      Boolean(order.is_test_mode),
    ]
  )

  const jobDefs: { queue: string; dedupeKey: string; payload: unknown }[] = [
    {
      queue: "entitlement.grant",
      dedupeKey: `entitlement.grant:${orderId}`,
      payload: { orderId, sku: order.sku, userId: order.user_id },
    },
    {
      queue: "accounting.issue_invoice",
      dedupeKey: `accounting.issue_invoice:${orderId}`,
      payload: {
        orderId,
        paymentMethod: outboxPaymentMethod,
        amountCents: expectedAmountCents,
      },
    },
    {
      queue: "email.order_paid",
      dedupeKey: `email.order_paid:${orderId}`,
      payload: {
        orderId,
        buyerEmail: order.buyer_email ?? stripeCustomerEmail,
        amountCents: expectedAmountCents,
      },
    },
    ...(order.parcel_eid
      ? [
          {
            queue: "export-pdf",
            dedupeKey: `export-pdf:${orderId}`,
            payload: {
              orderId,
              parcelEid: order.parcel_eid,
              sku: order.sku,
              prewarm: true,
            },
          },
        ]
      : []),
  ]

  try {
    await tx.query("SAVEPOINT job_queue_sp")
    for (const job of jobDefs) {
      await tx.query(
        `INSERT INTO core.job_queue (queue, dedupe_key, payload, run_at, max_attempts)
         VALUES ($1, $2, $3::jsonb, now(), 5)
         ON CONFLICT (queue, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`,
        [job.queue, job.dedupeKey, JSON.stringify(job.payload)]
      )
    }
    await tx.query("RELEASE SAVEPOINT job_queue_sp")
  } catch (err) {
    try {
      await tx.query("ROLLBACK TO SAVEPOINT job_queue_sp")
    } catch {
      // Ignore savepoint rollback error in mocked/non-PG clients
    }
    console.error("[markOrderPaid] core.job_queue enqueue failed", {
      orderId,
      error: err instanceof Error ? err.message : String(err),
    })
  }

  return {
    transitioned: true,
    order: { ...order, payment_state: "paid" },
  }
}

export interface PaymentPoolClient extends PaymentSqlClient {
  release?: () => void
}

export interface PaymentPoolLike extends PaymentSqlClient {
  connect?: () => Promise<PaymentPoolClient>
  withConnection?: <R>(
    fn: (pinnedSql: PaymentSqlClient) => Promise<R>
  ) => Promise<R>
}

async function runTxOnPinnedClient<T>(
  client: PaymentSqlClient,
  fn: (tx: PaymentSqlClient) => Promise<T>
): Promise<T> {
  await client.query("BEGIN")
  try {
    const result = await fn(client)
    await client.query("COMMIT")

    return result
  } catch (err) {
    console.error("[runInPaymentTransaction] transaction rolled back", {
      error: err instanceof Error ? err.message : String(err),
    })
    try {
      await client.query("ROLLBACK")
    } catch {
      // Ignore rollback error
    }
    throw err
  }
}

/**
 * Helper to execute `fn` inside a PostgreSQL transaction pinned to a single
 * connection. Prefers `withConnection` (e.g. `PinnedOpsSqlExecutor`), then
 * `pg.Pool.connect()`. Fails closed if neither is available so `BEGIN` /
 * `FOR UPDATE` / `SAVEPOINT` / `COMMIT` never scatter across pool connections.
 */
export async function runInPaymentTransaction<T>(
  poolOrClient: PaymentPoolLike,
  fn: (tx: PaymentSqlClient) => Promise<T>
): Promise<T> {
  if (typeof poolOrClient.withConnection === "function") {
    return poolOrClient.withConnection((pinned) =>
      runTxOnPinnedClient(pinned, fn)
    )
  }

  if (typeof poolOrClient.connect === "function") {
    const client = await poolOrClient.connect()
    try {
      return await runTxOnPinnedClient(client, fn)
    } finally {
      if (typeof client.release === "function") {
        client.release()
      }
    }
  }

  throw new Error(
    "runInPaymentTransaction requires a pinned connection provider (withConnection() or connect())"
  )
}
