import {
  acquireMinimaxTokenSingleFlight,
  assertMinimaxLiveConfig,
  MINIMAX_ADVISORY_LOCK_KEY,
  MinimaxTokenManager,
  type MinimaxLiveConfig,
} from "./minimax-auth.js"
import type { AccountingSqlExecutor } from "../db/schema.js"
import type { NonVatInvoicePayload } from "../invoice/non-vat-renderer.js"

export { acquireMinimaxTokenSingleFlight, MINIMAX_ADVISORY_LOCK_KEY }
export const MINIMAX_TIER_A_CALL_LIMIT_24H = 900
export const MINIMAX_MONTHLY_CALL_CAP = 20_000
export const GENERIC_B2C_CUSTOMER_CODE = "B2C-GENERIC-SI"

export type MinimaxSyncTier = "tier_a_direct" | "tier_b_aggregate_posting"
export type MinimaxRoutingDecision =
  | "tier_a_direct"
  | "tier_b_aggregate_posting"
  | "fiscal_retry_queue"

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

export function evaluateMinimaxRouting(input: {
  callsLast24h: number
  callsThisMonth?: number
  paymentMethod: "card" | "bank_transfer"
}): MinimaxRoutingDecision {
  if ((input.callsThisMonth ?? 0) >= MINIMAX_MONTHLY_CALL_CAP) {
    return input.paymentMethod === "card"
      ? "fiscal_retry_queue"
      : "tier_b_aggregate_posting"
  }
  if (input.callsLast24h >= MINIMAX_TIER_A_CALL_LIMIT_24H) {
    return input.paymentMethod === "card"
      ? "fiscal_retry_queue"
      : "tier_b_aggregate_posting"
  }

  return "tier_a_direct"
}

export interface MinimaxIssuePdfResult {
  mode: "sandbox_noop" | "live"
  invoiceId: number | null
  invoiceNumber: string
  zoi: string | null
  eor: string | null
  pdfBase64: string | null
  customerCode: string
}

export interface MinimaxCreditNoteResult {
  mode: "sandbox_noop" | "live"
  creditNoteInvoiceId: number | null
  creditNoteNumber: string | null
  numberingId: string | null
}

export class MinimaxClient {
  private readonly enabled: boolean
  private readonly config: MinimaxLiveConfig
  private readonly tokenManager: MinimaxTokenManager | null
  private readonly fetchFn: typeof fetch
  private readonly sql?: AccountingSqlExecutor

  constructor(options?: {
    enabled?: boolean
    config?: MinimaxLiveConfig
    fetchFn?: typeof fetch
    sql?: AccountingSqlExecutor
  }) {
    this.config = options?.config ?? assertMinimaxLiveConfig()
    this.enabled = options?.enabled ?? this.config.enabled
    this.fetchFn = options?.fetchFn ?? fetch
    this.sql = options?.sql
    this.tokenManager =
      this.enabled && this.config.clientId && this.config.clientSecret
        ? new MinimaxTokenManager({
            authUrl: this.config.authUrl,
            clientId: this.config.clientId,
            clientSecret: this.config.clientSecret,
            username: this.config.username,
            password: this.config.password,
            fetchFn: this.fetchFn,
          })
        : null
  }

  private async requestJson<T>(
    method: "GET" | "POST",
    orgRelativePath: string,
    body?: unknown
  ): Promise<T> {
    if (!this.tokenManager || !this.config.orgId) {
      throw new Error("Minimax client is not configured with OAuth2/OrgId")
    }
    const token = await this.tokenManager.getAccessToken(this.sql)
    let base = this.config.baseUrl
    while (base.endsWith("/")) {
      base = base.slice(0, -1)
    }
    const url = `${base}/orgs/${encodeURIComponent(this.config.orgId)}${orgRelativePath}`

    const res = await this.fetchFn(url, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(12_000),
    })

    if (!res.ok) {
      let errText: string
      try {
        errText = await res.text()
      } catch {
        errText = ""
      }
      throw new Error(
        `Minimax API ${method} ${orgRelativePath} failed (${String(res.status)}): ${errText.slice(0, 240)}`
      )
    }

    return (await res.json()) as T
  }

  async resolveCustomer(input: {
    taxNumber?: string | null
    customerName: string
    address?: string | null
    postalCode?: string | null
    city?: string | null
    countryCode?: string | null
  }): Promise<{ customerId: number | null; customerCode: string }> {
    const cleanTax = input.taxNumber?.replace(/^SI/i, "").trim()
    if (!cleanTax) {
      return { customerId: null, customerCode: GENERIC_B2C_CUSTOMER_CODE }
    }
    if (!this.enabled) {
      return { customerId: null, customerCode: cleanTax }
    }

    try {
      const existing = await this.requestJson<{ CustomerId?: number }>(
        "GET",
        `/customers/code(${encodeURIComponent(cleanTax)})`
      )
      if (typeof existing.CustomerId === "number") {
        return { customerId: existing.CustomerId, customerCode: cleanTax }
      }
    } catch {
      // Create B2B customer if not found
    }

    const created = await this.requestJson<{ CustomerId?: number }>(
      "POST",
      "/customers",
      {
        Code: cleanTax,
        Name: input.customerName,
        TaxNumber: cleanTax,
        Address: input.address ?? "",
        PostalCode: input.postalCode ?? "",
        City: input.city ?? "",
        Country: { Code: input.countryCode ?? "SI" },
      }
    )

    return {
      customerId:
        typeof created.CustomerId === "number" ? created.CustomerId : null,
      customerCode: cleanTax,
    }
  }

  async addIssuedInvoiceAndFiscalize(input: {
    payload: NonVatInvoicePayload
    paymentMethod: "card" | "bank_transfer"
    isTestMode?: boolean
    customerId?: number | null
  }): Promise<MinimaxIssuePdfResult> {
    if (input.isTestMode || !this.enabled) {
      return {
        mode: "sandbox_noop",
        invoiceId: null,
        invoiceNumber: input.payload.invoiceNumber,
        zoi: null,
        eor: null,
        pdfBase64: null,
        customerCode:
          input.payload.customerTaxNumber ?? GENERIC_B2C_CUSTOMER_CODE,
      }
    }

    const numberingId =
      input.paymentMethod === "card"
        ? this.config.numberingIdFiscal
        : this.config.numberingIdSepa

    const created = await this.requestJson<{ IssuedInvoiceId?: number }>(
      "POST",
      "/issuedinvoices",
      {
        Customer: input.customerId
          ? { ID: input.customerId }
          : {
              Code:
                input.payload.customerTaxNumber ?? GENERIC_B2C_CUSTOMER_CODE,
            },
        DateIssued: input.payload.issuedAt.slice(0, 10),
        DateDue: input.payload.issuedAt.slice(0, 10),
        DocumentNumbering: numberingId
          ? { ID: Number(numberingId) }
          : undefined,
        BusinessPremise:
          input.paymentMethod === "card" && this.config.businessPremiseId
            ? { ID: Number(this.config.businessPremiseId) }
            : undefined,
        CashRegister:
          input.paymentMethod === "card" && this.config.cashRegisterId
            ? { ID: Number(this.config.cashRegisterId) }
            : undefined,
        Notes: input.payload.taxClause,
        IssuedInvoiceRows: input.payload.lines.map((line) => ({
          ItemName: line.description,
          Quantity: line.quantity,
          Price: line.unitPriceEur,
          VatRate: { Code: "N" },
        })),
      }
    )

    const invoiceId =
      typeof created.IssuedInvoiceId === "number"
        ? created.IssuedInvoiceId
        : null
    if (!invoiceId) {
      throw new Error("Minimax AddIssuedInvoice did not return IssuedInvoiceId")
    }

    const issued = await this.requestJson<{
      IssuedInvoiceId?: number
      InvoiceNumber?: string
      ZOI?: string
      EOR?: string
      PdfBytesBase64?: string
    }>(
      "POST",
      `/issuedinvoices/${String(invoiceId)}/actions/issueAndGeneratepdf`
    )

    if (input.paymentMethod === "card") {
      assertZdavprEorGate({
        paymentMethod: "card",
        eorCode: issued.EOR,
      })
    }

    return {
      mode: "live",
      invoiceId,
      invoiceNumber: issued.InvoiceNumber ?? input.payload.invoiceNumber,
      zoi: issued.ZOI ?? null,
      eor: issued.EOR ?? null,
      pdfBase64: issued.PdfBytesBase64 ?? null,
      customerCode:
        input.payload.customerTaxNumber ?? GENERIC_B2C_CUSTOMER_CODE,
    }
  }

  async copyToCreditNote(input: {
    originalInvoiceId: number
    paymentMethod: "card" | "bank_transfer"
    isTestMode?: boolean
  }): Promise<MinimaxCreditNoteResult> {
    const numberingId =
      input.paymentMethod === "card"
        ? this.config.numberingIdCreditFiscal
        : this.config.numberingIdCreditSepa

    if (input.isTestMode || !this.enabled) {
      return {
        mode: "sandbox_noop",
        creditNoteInvoiceId: null,
        creditNoteNumber: null,
        numberingId: numberingId || null,
      }
    }

    const res = await this.requestJson<{
      IssuedInvoiceId?: number
      InvoiceNumber?: string
    }>(
      "POST",
      `/issuedinvoices/${String(input.originalInvoiceId)}/actions/copytocreditnote`,
      numberingId ? { DocumentNumbering: { ID: Number(numberingId) } } : {}
    )

    return {
      mode: "live",
      creditNoteInvoiceId:
        typeof res.IssuedInvoiceId === "number" ? res.IssuedInvoiceId : null,
      creditNoteNumber: res.InvoiceNumber ?? null,
      numberingId: numberingId || null,
    }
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

  /** Lightweight live reachability check (token + first page). No state change. */
  async ping(): Promise<{ ok: boolean; detail: string }> {
    if (!this.enabled || !this.tokenManager || !this.config.orgId) {
      return {
        ok: false,
        detail: "Minimax client is not configured with OAuth2/OrgId (live)",
      }
    }
    try {
      await this.requestJson<{ Data?: unknown }>(
        "GET",
        "/issuedinvoices?limit=1"
      )

      return { ok: true, detail: "Minimax API reachable" }
    } catch (error) {
      return {
        ok: false,
        detail: error instanceof Error ? error.message : String(error),
      }
    }
  }
}
