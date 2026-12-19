import type { SqlExecutor } from "@itservant/core/worker"
import {
  markOrderPaid,
  runInPaymentTransaction,
  type MinimalPgQueryClient,
  type PaymentPoolLike,
  type PaymentSqlClient,
} from "@itservant/mod-ops"

export interface RevolutReconcileResult {
  skipped: boolean
  matched: number
  mismatched: number
}

interface PendingSepaOrderRow {
  order_id: string
  unit_amount_cents: number | string
  buyer_email: string | null
  payment_reference_rf?: string | null
}

interface RevolutTxLeg {
  account_id?: string
  amount?: number
  currency?: string
  description?: string
}

interface RevolutTransaction {
  id?: string
  state?: string
  reference?: string
  legs?: RevolutTxLeg[]
}

const SI00_RE = /\bSI00[\s-]*([A-Z0-9]{8})\b/i
/** ISO 11649 `RF` reference (e.g. `RF182026000023`); checksum verified on match. */
const RF_RE = /RF\d{2}\d{2,21}/i
const RF_CHECK_RE = /^RF(\d{2})(\d{2,21})$/

/** Strips spaces/hyphens and uppercases an RF reference for the match index. */
function normalizeRf(raw: string): string {
  return raw.toUpperCase().replaceAll(/[\s-]/g, "")
}

/**
 * Verifies the ISO 11649 mod-97 checksum of a normalized RF reference
 * (letters map A=10..Z=35; check digits = `98 - (value mod 97)`).
 */
export function isValidRfChecksum(normalized: string): boolean {
  const m = RF_CHECK_RE.exec(normalized)
  if (!m) return false
  const digits = normalized
    .slice(4)
    .replaceAll(/[A-Z]/g, (ch) => String(ch.codePointAt(0)! - 55))
  const remainder = BigInt(`${digits}2715${m[1]}`) % 97n

  return remainder === 1n
}

export async function reconcileRevolutSepaTransactions(input: {
  sql: SqlExecutor
  /**
   * When provided, `runInPaymentTransaction` leases a pinned connection so the
   * `SAVEPOINT` inside `markOrderPaid` executes on the same session (D2).
   */
  pool?: PaymentPoolLike
  fetchFn?: typeof fetch
  logger?: {
    info: (msg: string, meta?: Record<string, unknown>) => void
    warn: (msg: string, meta?: Record<string, unknown>) => void
  }
}): Promise<RevolutReconcileResult> {
  const token = process.env.REVOLUT_API_TOKEN?.trim()
  const accountId = process.env.REVOLUT_ACCOUNT_ID?.trim()
  if (!token || !accountId) {
    return { skipped: true, matched: 0, mismatched: 0 }
  }

  const baseUrl =
    process.env.REVOLUT_API_BASE_URL?.trim() ||
    "https://b2b.revolut.com/api/1.0"
  const fetchImpl = input.fetchFn ?? fetch
  const res = await fetchImpl(
    `${baseUrl}/transactions?type=transfer&count=100`,
    {
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/json",
      },
      signal: AbortSignal.timeout(8000),
    }
  )
  if (!res.ok) {
    throw new Error(`Revolut API returned ${String(res.status)}`)
  }

  const txs = (await res.json()) as RevolutTransaction[]
  if (!Array.isArray(txs) || txs.length === 0) {
    return { skipped: false, matched: 0, mismatched: 0 }
  }

  const pendingOrders = await input.sql<PendingSepaOrderRow>(
    `SELECT o.order_id,
            COALESCE(o.amount_charged_cents, COALESCE(ROUND(pv.amount * 100)::int, 0)) AS unit_amount_cents,
            o.acquisition->>'buyerEmail' AS buyer_email,
            o.payment_reference_rf
     FROM ops.order_ext o
     LEFT JOIN pricing.price_version pv ON pv.id = o.price_version_id
     WHERE o.payment_method = 'bank_transfer'
       AND o.payment_state IN ('awaiting_bank_transfer', 'expired_unpaid')
       AND COALESCE(o.is_test_mode, false) = false`
  )

  const orderByPrefix = new Map<string, PendingSepaOrderRow>()
  const orderByRf = new Map<string, PendingSepaOrderRow>()
  for (const row of pendingOrders) {
    orderByPrefix.set(row.order_id.slice(0, 8).toUpperCase(), row)
    const rf = row.payment_reference_rf?.trim()
    if (rf) {
      orderByRf.set(normalizeRf(rf), row)
    }
  }

  const pgClient: MinimalPgQueryClient = {
    query: async (text, params) => ({
      rows: [...(await input.sql<Record<string, unknown>>(text, params))],
    }),
  }

  let matched = 0
  let mismatched = 0

  for (const tx of txs) {
    if (tx.state !== "completed" || !tx.id) continue
    const leg = (tx.legs ?? []).find(
      (l) =>
        l.account_id === accountId &&
        l.currency === "EUR" &&
        Number(l.amount) > 0
    )
    if (!leg) continue

    const refSource = `${tx.reference ?? ""} ${leg.description ?? ""}`
    // ISO 11649 RF references are matched first (mod-97 verified); the legacy
    // SI00 <hex> prefix stays as a read-only fallback for historical open
    // orders whose payment_reference_rf is NULL (blueprint §7.1).
    const rfCandidate =
      RF_RE.exec(normalizeRf(tx.reference ?? ""))?.[0] ??
      RF_RE.exec(normalizeRf(leg.description ?? ""))?.[0]
    let order: PendingSepaOrderRow | null = null
    let matchedRf = false
    if (rfCandidate && isValidRfChecksum(rfCandidate)) {
      const candidate = orderByRf.get(rfCandidate)
      if (candidate) {
        order = candidate
        matchedRf = true
      }
    }
    if (!order) {
      const refMatch = SI00_RE.exec(refSource)
      if (!refMatch?.[1]) continue
      order = orderByPrefix.get(refMatch[1].toUpperCase()) ?? null
    }
    if (!order) continue

    const txCents = Math.round(Number(leg.amount) * 100)
    const expectedCents = Number(order.unit_amount_cents)
    const revolutTxId = tx.id

    if (txCents !== expectedCents) {
      mismatched += 1
      input.logger?.warn("Revolut SEPA amount mismatch; order kept locked", {
        orderId: order.order_id,
        revolutTxId,
        expectedCents,
        txCents,
      })
      continue
    }

    const markPoolConnection =
      typeof input.pool?.connect === "function"
        ? (input.pool as unknown as PaymentPoolLike)
        : (pgClient as unknown as PaymentPoolLike)

    const markResult = await runInPaymentTransaction(
      markPoolConnection,
      (paymentTx) =>
        markOrderPaid(
          paymentTx as unknown as PaymentSqlClient,
          order.order_id,
          {
            kind: "revolut_tx",
            txId: revolutTxId,
            amountCents: txCents,
            reference: refSource.trim(),
          }
        )
    )
    if (!markResult.transitioned) {
      continue
    }

    matched += 1
    if (matchedRf) {
      orderByRf.delete(rfCandidate!)
    } else {
      orderByPrefix.delete(order.order_id.slice(0, 8).toUpperCase())
    }
  }

  input.logger?.info("Completed Revolut SEPA reconciliation", {
    matched,
    mismatched,
  })

  return { skipped: false, matched, mismatched }
}
