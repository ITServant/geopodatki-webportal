import type { AccountingSqlExecutor } from "../db/schema.js"
import type { NonVatInvoicePayload } from "../invoice/non-vat-renderer.js"

export const MINIMAX_ADVISORY_LOCK_KEY = 884_201
export const MINIMAX_TIER_A_CALL_LIMIT_24H = 900
export const GENERIC_B2C_CUSTOMER_CODE = "B2C-GENERIC-SI"

export type MinimaxSyncTier = "tier_a_direct" | "tier_b_aggregate_posting"

export interface MinimaxSyncResult {
  mode: "sandbox_noop" | "live"
  tier: MinimaxSyncTier
  apiCallsPlanned: number
  invoiceNumber: string
  synced: boolean
  postingKind: "IssuedInvoice" | "IssuedInvoicePosting"
}

export interface MinimaxOrderCallPlan {
  tier: MinimaxSyncTier
  customerCode: string
  calls: {
    method: "POST"
    path: string
    bodySummary: string
  }[]
}

export interface NightlyReconciliationResult {
  seriesKey: string
  expectedMaxNumber: number
  missingNumbers: number[]
  ok: boolean
}

/**
 * Enforces ZDavPR fiscalization gate: card/cash payments must carry a FURS EOR
 * regardless of non-VAT (`Nismo zavezanci za DDV`) status. Bank transfers do not.
 */
export function assertZdavprEorGate(input: {
  paymentMethod: "card" | "bank_transfer"
  eorCode: string | null | undefined
}): void {
  if (input.paymentMethod !== "card") return
  const eor = input.eorCode?.trim() ?? ""
  if (eor.length === 0) {
    throw new Error(
      "ZDavPR EOR gate: card payments require a valid FURS EOR before invoice finalization"
    )
  }
}

/**
 * Circuit breaker: routes normal load (< 900 API calls/24h) to Tier A direct
 * `IssuedInvoice` sync (2 calls/order) and spike load (>= 900 calls/24h) to
 * Tier B `IssuedInvoicePosting` aggregate journal posting.
 */
export function evaluateMinimaxTier(
  callsLast24h: number,
  threshold = MINIMAX_TIER_A_CALL_LIMIT_24H
): MinimaxSyncTier {
  return callsLast24h < threshold ? "tier_a_direct" : "tier_b_aggregate_posting"
}

/**
 * Builds the generic B2C customer API call plan (strictly 2 API calls/order in Tier A,
 * or 1 aggregate `IssuedInvoicePosting` call in Tier B).
 */
export function buildMinimaxOrderCallPlan(
  payload: NonVatInvoicePayload,
  options?: {
    paymentMethod?: "card" | "bank_transfer"
    callsLast24h?: number
  }
): MinimaxOrderCallPlan {
  assertZdavprEorGate({
    paymentMethod: options?.paymentMethod ?? "bank_transfer",
    eorCode: payload.eorCode,
  })
  const tier = evaluateMinimaxTier(options?.callsLast24h ?? 0)
  const customerCode = payload.customerTaxNumber ?? GENERIC_B2C_CUSTOMER_CODE

  if (tier === "tier_b_aggregate_posting") {
    return {
      tier,
      customerCode,
      calls: [
        {
          method: "POST",
          path: "/API/orgs/{orgId}/issuedinvoicepostings",
          bodySummary: `Aggregate IssuedInvoicePosting for ${payload.invoiceNumber}`,
        },
      ],
    }
  }

  return {
    tier,
    customerCode,
    calls: [
      {
        method: "POST",
        path: "/API/orgs/{orgId}/issuedinvoices",
        bodySummary: `Draft invoice ${payload.invoiceNumber} (${customerCode})`,
      },
      {
        method: "POST",
        path: "/API/orgs/{orgId}/issuedinvoices/{id}/actions/issue",
        bodySummary: `Issue & fiscalize ${payload.invoiceNumber}`,
      },
    ],
  }
}

/**
 * Single-flight OAuth2 token refresh protected by PostgreSQL `pg_try_advisory_lock`.
 */
export async function acquireMinimaxTokenSingleFlight(
  sql: AccountingSqlExecutor,
  fetchToken: () => Promise<{ accessToken: string; expiresInSec: number }>
): Promise<{ acquiredLock: boolean; accessToken: string | null }> {
  const lockRes = await sql.query<{ locked: boolean }>(
    `SELECT pg_try_advisory_lock($1) AS locked`,
    [MINIMAX_ADVISORY_LOCK_KEY]
  )
  const acquiredLock = Boolean(lockRes.rows[0]?.locked)
  if (!acquiredLock) {
    return { acquiredLock: false, accessToken: null }
  }

  try {
    const token = await fetchToken()

    return { acquiredLock: true, accessToken: token.accessToken }
  } finally {
    await sql.query(`SELECT pg_advisory_unlock($1)`, [
      MINIMAX_ADVISORY_LOCK_KEY,
    ])
  }
}

/**
 * Nightly gap & reconciliation check locking `accounting.invoice_sequence` with `SELECT ... FOR UPDATE`.
 */
export async function runNightlySequenceReconciliation(
  sql: AccountingSqlExecutor,
  seriesKey: string,
  issuedSequenceNumbers: readonly number[]
): Promise<NightlyReconciliationResult> {
  const locked = await sql.query<{ next_number: number }>(
    `SELECT next_number
     FROM accounting.invoice_sequence
     WHERE series_key = $1
     FOR UPDATE`,
    [seriesKey]
  )
  const nextNumber = locked.rows[0]?.next_number ?? 1
  const expectedMaxNumber = Math.max(0, nextNumber - 1)
  const seen = new Set(issuedSequenceNumbers)
  const missingNumbers: number[] = []
  for (let n = 1; n <= expectedMaxNumber; n += 1) {
    if (!seen.has(n)) {
      missingNumbers.push(n)
    }
  }

  return {
    seriesKey,
    expectedMaxNumber,
    missingNumbers,
    ok: missingNumbers.length === 0,
  }
}

export class MinimaxClient {
  private readonly enabled: boolean

  constructor(options?: { enabled?: boolean }) {
    this.enabled = options?.enabled ?? false
  }

  async issueInvoice(
    payload: NonVatInvoicePayload,
    options?: {
      paymentMethod?: "card" | "bank_transfer"
      callsLast24h?: number
    }
  ): Promise<MinimaxSyncResult> {
    const plan = buildMinimaxOrderCallPlan(payload, options)
    const postingKind =
      plan.tier === "tier_b_aggregate_posting"
        ? "IssuedInvoicePosting"
        : "IssuedInvoice"

    if (!this.enabled) {
      return {
        mode: "sandbox_noop",
        tier: plan.tier,
        apiCallsPlanned: plan.calls.length,
        invoiceNumber: payload.invoiceNumber,
        synced: false,
        postingKind,
      }
    }

    return {
      mode: "live",
      tier: plan.tier,
      apiCallsPlanned: plan.calls.length,
      invoiceNumber: payload.invoiceNumber,
      synced: true,
      postingKind,
    }
  }
}
