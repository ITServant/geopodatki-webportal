import {
  acquireMinimaxTokenSingleFlight,
  assertMinimaxLiveConfig,
  MINIMAX_ADVISORY_LOCK_KEY,
  MinimaxTokenManager,
  normalizeMinimaxApiBaseUrl,
  type MinimaxLiveConfig,
} from "./minimax-auth.js"
import type { AccountingSqlExecutor } from "../db/schema.js"
import {
  NON_VAT_INVOICE_CLAUSE,
  type NonVatInvoicePayload,
} from "../invoice/non-vat-renderer.js"

/**
 * Fail-closed guard guaranteeing ECO-VIVO d.o.o.'s non-VAT status
 * (`1. odst. 94. člena ZDDV-1`) on every outgoing B2B and B2C invoice payload.
 */
export function assertNonVatInvoicePayload(
  payload: NonVatInvoicePayload
): void {
  if (payload.taxRegime !== "non_vat") {
    throw new Error(
      `Non-VAT guard: expected taxRegime='non_vat', got '${String(payload.taxRegime)}'`
    )
  }
  if (payload.vatRate !== null) {
    throw new Error(
      `Non-VAT guard: expected vatRate=null (zero 22% VAT), got '${String(payload.vatRate)}'`
    )
  }
  if (payload.taxClause !== NON_VAT_INVOICE_CLAUSE) {
    throw new Error(
      `Non-VAT guard: missing statutory exemption clause (${NON_VAT_INVOICE_CLAUSE})`
    )
  }
}

/**
 * Unwraps Minimax's `{ ValidationMessages, Data }` action response envelope
 * (supporting both PascalCase `Data` and camelCase `data`). Returns `raw` as-is
 * when the response is already a flat entity object.
 */
export function unwrapMinimaxDataEnvelope<T>(raw: unknown): T {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const rec = raw as Record<string, unknown>
    const inner = rec.Data ?? rec.data
    if (inner && typeof inner === "object" && !Array.isArray(inner)) {
      return inner as T
    }
  }

  return raw as T
}

function extractMinimaxPdfBase64(
  data: Record<string, unknown> | null | undefined
): string | null {
  if (!data) return null
  const candidates = [
    data.PdfBytesBase64,
    data.pdfBytesBase64,
    data.AttachmentData,
    data.attachmentData,
  ]
  for (const val of candidates) {
    if (typeof val === "string" && val.trim().length > 0) {
      return val.trim()
    }
  }

  return null
}

function isNonFiscalPaymentMethodConflict(err: unknown): boolean {
  if (!(err instanceof MinimaxHttpError) || err.status !== 409) {
    return false
  }
  const msg = err.message.toLowerCase()

  return (
    msg.includes("davčno potrjevanje") ||
    msg.includes("davcno potrjevanje") ||
    msg.includes("način plačila") ||
    msg.includes("nacin placila")
  )
}

/**
 * Formats invoice `Notes` with the statutory non-VAT clause and an optional
 * deterministic `[ref:<externalRef>]` marker for retry idempotency lookups.
 */
export function formatMinimaxInvoiceNotes(
  taxClause: string,
  externalRef?: string | null
): string {
  const cleanRef = externalRef?.trim()
  if (!cleanRef) {
    return taxClause
  }

  return `${taxClause} [ref:${cleanRef}]`
}

/**
 * Ensures an existing Minimax `Notes` value contains the statutory non-VAT
 * exemption clause while preserving any existing `[ref:...]` marker or text.
 */
export function ensureNonVatClauseInNotes(existingNotes: unknown): {
  notes: string
  changed: boolean
} {
  const current = typeof existingNotes === "string" ? existingNotes.trim() : ""
  if (current.includes(NON_VAT_INVOICE_CLAUSE)) {
    return { notes: current, changed: false }
  }
  if (!current) {
    return { notes: NON_VAT_INVOICE_CLAUSE, changed: true }
  }

  return {
    notes: `${NON_VAT_INVOICE_CLAUSE} ${current}`,
    changed: true,
  }
}

export {
  acquireMinimaxTokenSingleFlight,
  MINIMAX_ADVISORY_LOCK_KEY,
  normalizeMinimaxApiBaseUrl,
}
export const MINIMAX_TIER_A_CALL_LIMIT_24H = 900
export const MINIMAX_MONTHLY_CALL_CAP = 20_000
export const GENERIC_B2C_CUSTOMER_CODE = "B2C-GENERIC-SI"

/**
 * Minimax rejects negative `Price` / `PriceWithVAT` with HTTP 409 on regular
 * issued invoices (`InvoiceType: "R"`), while allowing negative `Quantity`
 * with positive `Price`. Normalizes negative proration / credit lines so the
 * line total stays negative without triggering a 409.
 */
export function normalizeMinimaxInvoiceLine(line: {
  quantity: number
  unitPriceEur: number
}): { quantity: number; price: number } {
  if (line.unitPriceEur < 0 || line.quantity < 0) {
    return {
      quantity: -Math.abs(line.quantity),
      price: Math.abs(line.unitPriceEur),
    }
  }

  return {
    quantity: line.quantity,
    price: line.unitPriceEur,
  }
}

/**
 * Formats a VAT identification number with its 2-letter country prefix (default `SI`),
 * as required by Minimax when `SubjectToVAT === "D"`.
 */
export function normalizeVatIdentificationNumber(
  taxNumber: string | null | undefined,
  countryCode = "SI"
): string {
  const raw = (taxNumber ?? "").replaceAll(/\s+/g, "").toUpperCase()
  if (!raw) return ""
  if (/^[A-Z]{2}\d+$/.test(raw)) {
    return raw
  }
  const prefix = (countryCode.trim() || "SI").toUpperCase()

  return `${prefix}${raw}`
}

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

export class MinimaxHttpError extends Error {
  readonly status: number
  readonly method: string
  readonly path: string

  constructor(
    message: string,
    options: { status: number; method: string; path: string }
  ) {
    super(message)
    this.name = "MinimaxHttpError"
    this.status = options.status
    this.method = options.method
    this.path = options.path
  }
}

export type MinimaxReportTemplateType = "IR" | "UP" | "PR" | "PUPN" | "DP"

export interface MinimaxDraftInvoiceResult {
  mode: "draft"
  invoiceId: number
  invoiceNumber: string
  minimaxOrgId: string
  customerCode: string
}

export interface MinimaxLookupInvoiceResult {
  invoiceId: number
  invoiceNumber: string
  status?: string | null
  rowVersion?: string | null
  zoi: string | null
  eor: string | null
  pdfBase64: string | null
  notes: string | null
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
  zoi: string | null
  eor: string | null
  pdfBase64: string | null
}

export class MinimaxClient {
  private readonly enabled: boolean
  private readonly config: MinimaxLiveConfig
  private readonly tokenManager: MinimaxTokenManager | null
  private readonly fetchFn: typeof fetch
  private readonly sql?: AccountingSqlExecutor
  private readonly getRetryDelaysMs: readonly number[]
  private readonly currencyIdCache = new Map<string, number>()
  private readonly vatRateIdCache = new Map<string, number>()
  private readonly countryIdCache = new Map<string, number>()
  private readonly reportTemplateIdCache = new Map<string, number>()
  private readonly paymentMethodIdCache = new Map<string, number>()

  constructor(options?: {
    enabled?: boolean
    config?: MinimaxLiveConfig
    fetchFn?: typeof fetch
    sql?: AccountingSqlExecutor
    getRetryDelaysMs?: readonly number[]
  }) {
    this.config = options?.config ?? assertMinimaxLiveConfig()
    this.enabled = options?.enabled ?? this.config.enabled
    this.fetchFn = options?.fetchFn ?? fetch
    this.sql = options?.sql
    this.getRetryDelaysMs = options?.getRetryDelaysMs ?? [700, 1800]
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

  private assertLiveFiscalizationAllowed(operation: string): void {
    if (
      this.config.paymentMode !== "live" ||
      this.config.draftOnly ||
      this.config.minimaxEnv !== "live"
    ) {
      throw new Error(
        `Safety guard: ${operation} is blocked unless PAYMENT_MODE=live, MINIMAX_ENV=live, and MINIMAX_DRAFT_ONLY=false`
      )
    }
  }

  private parseLocationId(headers?: Headers | null): number | null {
    const location = headers?.get?.("location") ?? null
    if (!location) {
      return null
    }
    const match =
      /\/(\d+)\/?$/.exec(location.trim()) ?? /(\d+)$/.exec(location.trim())
    if (!match?.[1]) {
      return null
    }
    const parsed = Number(match[1])

    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null
  }

  private async requestJsonWithLocation<T>(
    method: "GET" | "POST" | "PUT",
    orgRelativePath: string,
    body?: unknown
  ): Promise<{ data: T; locationId: number | null; status: number }> {
    if (!this.tokenManager || !this.config.orgId) {
      throw new Error("Minimax client is not configured with OAuth2/OrgId")
    }
    const token = await this.tokenManager.getAccessToken(this.sql)
    const base = normalizeMinimaxApiBaseUrl(this.config.baseUrl)
    const url = `${base}/orgs/${encodeURIComponent(this.config.orgId)}${orgRelativePath}`

    const maxAttempts = method === "GET" ? this.getRetryDelaysMs.length + 1 : 1
    let res!: Response
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      res = await this.fetchFn(url, {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          accept: "application/json",
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(12_000),
      })

      if (
        method === "GET" &&
        (res.status === 429 || res.status === 503) &&
        attempt < this.getRetryDelaysMs.length
      ) {
        const delayMs = this.getRetryDelaysMs[attempt] ?? 700
        await new Promise((resolve) => {
          setTimeout(resolve, delayMs)
        })
        continue
      }
      break
    }

    if (!res.ok) {
      let errText: string
      try {
        errText = await res.text()
      } catch {
        errText = ""
      }
      throw new MinimaxHttpError(
        `Minimax API ${method} ${orgRelativePath} failed (${String(res.status)}): ${errText.slice(0, 1000)}`,
        { status: res.status, method, path: orgRelativePath }
      )
    }

    const locationId = this.parseLocationId(res.headers)
    if (res.status === 204) {
      return { data: {} as T, locationId, status: res.status }
    }

    // Support both real Response objects and Vitest mocks providing only .json()
    if (typeof res.text === "function") {
      const rawText = await res.text()
      if (!rawText.trim()) {
        return { data: {} as T, locationId, status: res.status }
      }
      try {
        return {
          data: JSON.parse(rawText) as T,
          locationId,
          status: res.status,
        }
      } catch {
        return { data: {} as T, locationId, status: res.status }
      }
    }

    return {
      data: (await res.json()) as T,
      locationId,
      status: res.status,
    }
  }

  private async requestJson<T>(
    method: "GET" | "POST" | "PUT",
    orgRelativePath: string,
    body?: unknown
  ): Promise<T> {
    const res = await this.requestJsonWithLocation<T>(
      method,
      orgRelativePath,
      body
    )

    return res.data
  }

  private async resolveIssuedInvoiceRowVersion(
    invoiceId: number,
    providedRowVersion?: string | null,
    context = "issued invoice"
  ): Promise<string> {
    const existing = providedRowVersion?.trim()
    if (existing) {
      return existing
    }
    const fetched = await this.requestJson<{ RowVersion?: string | null }>(
      "GET",
      `/issuedinvoices/${String(invoiceId)}`
    )
    const fetchedRowVersion = fetched?.RowVersion?.trim()
    if (!fetchedRowVersion) {
      throw new Error(
        `Minimax ${context} ${String(invoiceId)} missing RowVersion after fallback GET`
      )
    }

    return fetchedRowVersion
  }

  private async verifyIssuedEorGate(input: {
    invoiceId: number
    paymentMethod: "card" | "bank_transfer"
    status?: string | null
    eorCode?: string | null
  }): Promise<{ zoi?: string | null; eor?: string | null }> {
    if (input.paymentMethod !== "card") {
      return {}
    }
    if (typeof input.eorCode === "string" && input.eorCode.trim().length > 0) {
      return { eor: input.eorCode.trim() }
    }
    if (input.status === "I") {
      return {}
    }
    const detail = await this.getIssuedInvoice(input.invoiceId)
    if (detail?.eor && detail.eor.trim().length > 0) {
      return { zoi: detail.zoi, eor: detail.eor }
    }
    if (detail?.status === "I") {
      return {}
    }
    assertZdavprEorGate({
      paymentMethod: "card",
      eorCode: input.eorCode,
    })

    return {}
  }

  private async clearPaymentMethodsAndRefetchRowVersion(
    invoiceId: number
  ): Promise<string> {
    const draft = await this.requestJson<Record<string, unknown>>(
      "GET",
      `/issuedinvoices/${String(invoiceId)}`
    )
    const updatedDraft: Record<string, unknown> = {
      ...draft,
      IssuedInvoicePaymentMethods: [],
    }
    const putRes = await this.requestJson<Record<string, unknown>>(
      "PUT",
      `/issuedinvoices/${String(invoiceId)}`,
      updatedDraft
    )
    const unwrappedPut = unwrapMinimaxDataEnvelope<{
      RowVersion?: string | null
    }>(putRes)

    return this.resolveIssuedInvoiceRowVersion(
      invoiceId,
      unwrappedPut?.RowVersion,
      "credit note"
    )
  }

  private refCacheKey(code: string): string {
    return `${this.config.orgId}:${code}`
  }

  private async resolveCurrencyId(currencyCode = "EUR"): Promise<number> {
    const code = currencyCode.trim().toUpperCase()
    if (!code) {
      throw new TypeError(
        "Minimax resolveCurrencyId requires a non-empty Currency code"
      )
    }
    const cacheKey = this.refCacheKey(code)
    const cached = this.currencyIdCache.get(cacheKey)
    if (cached !== undefined) {
      return cached
    }
    const res = await this.requestJson<{ CurrencyId?: number }>(
      "GET",
      `/currencies/code(${encodeURIComponent(code)})`
    )
    if (typeof res.CurrencyId !== "number" || res.CurrencyId <= 0) {
      throw new Error(
        `Minimax currency '${code}' could not be resolved in org ${this.config.orgId}`
      )
    }
    this.currencyIdCache.set(cacheKey, res.CurrencyId)

    return res.CurrencyId
  }

  private async resolveVatRateId(vatRateCode = "N"): Promise<number> {
    const code = vatRateCode.trim().toUpperCase()
    if (!code) {
      throw new TypeError(
        "Minimax resolveVatRateId requires a non-empty VatRate code"
      )
    }
    const cacheKey = this.refCacheKey(code)
    const cached = this.vatRateIdCache.get(cacheKey)
    if (cached !== undefined) {
      return cached
    }
    const res = await this.requestJson<{ VatRateId?: number }>(
      "GET",
      `/vatrates/code(${encodeURIComponent(code)})`
    )
    if (typeof res.VatRateId !== "number" || res.VatRateId <= 0) {
      throw new Error(
        `Minimax VAT rate '${code}' could not be resolved in org ${this.config.orgId}`
      )
    }
    this.vatRateIdCache.set(cacheKey, res.VatRateId)

    return res.VatRateId
  }

  private async resolveCountryId(countryCode = "SI"): Promise<number> {
    const code = countryCode.trim().toUpperCase()
    if (!code) {
      throw new TypeError(
        "Minimax resolveCountryId requires a non-empty Country code"
      )
    }
    const cacheKey = this.refCacheKey(code)
    const cached = this.countryIdCache.get(cacheKey)
    if (cached !== undefined) {
      return cached
    }
    const res = await this.requestJson<{ CountryId?: number }>(
      "GET",
      `/countries/code(${encodeURIComponent(code)})`
    )
    if (typeof res.CountryId !== "number" || res.CountryId <= 0) {
      throw new Error(
        `Minimax country '${code}' could not be resolved in org ${this.config.orgId}`
      )
    }
    this.countryIdCache.set(cacheKey, res.CountryId)

    return res.CountryId
  }

  async resolveCustomer(input: {
    taxNumber?: string | null
    vatIdentificationNumber?: string | null
    subjectToVat?: "D" | "N"
    customerName: string
    address?: string | null
    postalCode?: string | null
    city?: string | null
    countryCode?: string | null
  }): Promise<{ customerId: number | null; customerCode: string }> {
    const countryCode = input.countryCode?.trim().toUpperCase() || "SI"
    const cleanTax = input.taxNumber?.replace(/^SI/i, "").trim()
    const subjectToVat: "D" | "N" = input.subjectToVat ?? (cleanTax ? "D" : "N")
    const isGenericB2c = !cleanTax && subjectToVat === "N"
    const vatId = isGenericB2c
      ? ""
      : normalizeVatIdentificationNumber(
          input.vatIdentificationNumber || input.taxNumber,
          countryCode
        )
    if (subjectToVat === "D" && !vatId) {
      throw new Error(
        "Minimax B2B customer (SubjectToVAT='D') requires VATIdentificationNumber"
      )
    }
    const customerCode = isGenericB2c
      ? GENERIC_B2C_CUSTOMER_CODE
      : cleanTax || vatId.replace(/^[A-Z]{2}/, "")
    if (!this.enabled) {
      return { customerId: null, customerCode }
    }

    try {
      const existing = await this.requestJson<{ CustomerId?: number }>(
        "GET",
        `/customers/code(${encodeURIComponent(customerCode)})`
      )
      if (typeof existing.CustomerId === "number") {
        return { customerId: existing.CustomerId, customerCode }
      }
    } catch (err) {
      if (!(err instanceof MinimaxHttpError && err.status === 404)) {
        throw err
      }
      // Create customer only when GET returned 404 Not Found
    }

    // Run reference lookups sequentially to avoid Minimax 503 Too many concurrent requests.
    const countryId = await this.resolveCountryId(countryCode)
    const currencyId = await this.resolveCurrencyId("EUR")

    const payload: Record<string, unknown> = isGenericB2c
      ? {
          Code: GENERIC_B2C_CUSTOMER_CODE,
          Name: "Končni kupec",
          Address: "Neznan",
          PostalCode: "1000",
          City: "Ljubljana",
          Country: { ID: countryId },
          Currency: { ID: currencyId },
          SubjectToVAT: "N",
          Usage: "D",
        }
      : {
          Code: customerCode,
          Name: input.customerName,
          TaxNumber: cleanTax || customerCode,
          SubjectToVAT: subjectToVat,
          Address: input.address ?? "",
          PostalCode: input.postalCode ?? "",
          City: input.city ?? "",
          Country: { ID: countryId },
          Currency: { ID: currencyId },
        }
    if (!isGenericB2c && subjectToVat === "D") {
      payload.VATIdentificationNumber = vatId
    }

    const created = await this.requestJsonWithLocation<{ CustomerId?: number }>(
      "POST",
      "/customers",
      payload
    )
    let customerId =
      typeof created.data.CustomerId === "number"
        ? created.data.CustomerId
        : created.locationId

    if (customerId === null) {
      const refetched = await this.requestJson<{ CustomerId?: number }>(
        "GET",
        `/customers/code(${encodeURIComponent(customerCode)})`
      )
      if (typeof refetched.CustomerId === "number") {
        customerId = refetched.CustomerId
      }
    }

    return {
      customerId,
      customerCode,
    }
  }

  async resolveItem(input: {
    code: string
    name: string
    unitOfMeasurement?: string
    priceEur: number
    currencyCode?: string
    vatRateId?: number
    vatRateCode?: string
  }): Promise<{ itemId: number; code: string }> {
    const code = input.code.trim()
    try {
      const existing = await this.requestJson<{ ItemId?: number }>(
        "GET",
        `/items/code(${encodeURIComponent(code)})`
      )
      if (typeof existing.ItemId === "number") {
        return { itemId: existing.ItemId, code }
      }
    } catch (err) {
      if (!(err instanceof MinimaxHttpError && err.status === 404)) {
        throw err
      }
      // Create service item only when GET returned 404 Not Found
    }

    const currencyCode =
      input.currencyCode === undefined
        ? "EUR"
        : input.currencyCode.trim().toUpperCase()
    if (!currencyCode) {
      throw new TypeError(
        `Minimax resolveItem requires a non-empty Currency code for ${code}`
      )
    }

    const currencyId = await this.resolveCurrencyId(currencyCode)

    let vatRateId: number
    if (input.vatRateId !== undefined) {
      if (!Number.isSafeInteger(input.vatRateId) || input.vatRateId <= 0) {
        throw new TypeError(
          `Minimax resolveItem received invalid vatRateId for ${code}`
        )
      }
      vatRateId = input.vatRateId
    } else {
      const vatRateCode =
        input.vatRateCode === undefined ? "N" : input.vatRateCode.trim()
      if (!vatRateCode) {
        throw new TypeError(
          `Minimax resolveItem requires a non-empty VatRate code for ${code}`
        )
      }
      vatRateId = await this.resolveVatRateId(vatRateCode)
    }

    const payload: Record<string, unknown> = {
      Code: code,
      Name: input.name,
      Description: input.name,
      ItemType: "S",
      UnitOfMeasurement: input.unitOfMeasurement ?? "kos",
      Price: Math.abs(input.priceEur),
      Currency: { ID: currencyId },
      VatRate: { ID: vatRateId },
    }

    const created = await this.requestJsonWithLocation<{ ItemId?: number }>(
      "POST",
      "/items",
      payload
    )
    let itemId =
      typeof created.data.ItemId === "number"
        ? created.data.ItemId
        : created.locationId

    if (itemId === null) {
      const refetched = await this.requestJson<{ ItemId?: number }>(
        "GET",
        `/items/code(${encodeURIComponent(code)})`
      )
      if (typeof refetched.ItemId === "number") {
        itemId = refetched.ItemId
      }
    }

    if (typeof itemId !== "number") {
      throw new TypeError(
        `Minimax POST /items did not return ItemId for ${code}`
      )
    }

    return { itemId, code }
  }

  async resolveReportTemplateId(
    displayType: MinimaxReportTemplateType = "IR"
  ): Promise<number> {
    const configuredId =
      displayType === "IR"
        ? this.config.reportTemplateIdIr
        : displayType === "UP"
          ? this.config.reportTemplateIdUp
          : displayType === "DP"
            ? this.config.reportTemplateIdDp
            : ""
    if (configuredId) {
      const parsed = Number(configuredId)
      if (Number.isSafeInteger(parsed) && parsed > 0) {
        return parsed
      }
    }

    const cacheKey = this.refCacheKey(displayType)
    const cached = this.reportTemplateIdCache.get(cacheKey)
    if (cached !== undefined) {
      return cached
    }

    const res = await this.requestJson<{
      Rows?: {
        ReportTemplateId?: number
        DisplayType?: string
        Default?: string
      }[]
    }>("GET", "/report-templates?PageSize=50")
    const rows = res.Rows ?? []
    const match =
      rows.find((r) => r.DisplayType === displayType && r.Default === "D") ??
      rows.find((r) => r.DisplayType === displayType)
    if (typeof match?.ReportTemplateId !== "number") {
      throw new TypeError(
        `Minimax report template with DisplayType='${displayType}' not found in org ${this.config.orgId}`
      )
    }
    this.reportTemplateIdCache.set(cacheKey, match.ReportTemplateId)

    return match.ReportTemplateId
  }

  async resolveIssuedInvoiceReportTemplateId(): Promise<number> {
    return this.resolveReportTemplateId("IR")
  }

  async resolvePaymentMethodId(type: "K" | "T"): Promise<number | null> {
    const cacheKey = this.refCacheKey(type)
    const cached = this.paymentMethodIdCache.get(cacheKey)
    if (cached !== undefined) {
      return cached
    }

    const res = await this.requestJson<{
      Rows?: {
        PaymentMethodId?: number
        ID?: number
        Type?: string
        Default?: string
      }[]
    }>("GET", "/paymentMethods?PageSize=50")
    const rows = res.Rows ?? []
    const match =
      rows.find((r) => r.Type === type && r.Default === "D") ??
      rows.find((r) => r.Type === type)
    const id =
      typeof match?.PaymentMethodId === "number"
        ? match.PaymentMethodId
        : typeof match?.ID === "number"
          ? match.ID
          : null
    if (id !== null && id > 0) {
      this.paymentMethodIdCache.set(cacheKey, id)

      return id
    }

    return null
  }

  /**
   * Read-only fetch of a single issued/draft invoice (`GET /issuedinvoices/{id}`).
   * Used for crash recovery and verifying `Notes`, `Status`, `InvoiceNumber`,
   * `ZOI`, `EOR`, and `PdfBytesBase64` (none of `Notes`/PDF are returned on list).
   */
  async getIssuedInvoice(
    invoiceId: number
  ): Promise<MinimaxLookupInvoiceResult | null> {
    if (!this.enabled || !Number.isSafeInteger(invoiceId) || invoiceId <= 0) {
      return null
    }
    const detail = await this.requestJson<{
      IssuedInvoiceId?: number
      InvoiceNumber?: string | null
      Status?: string | null
      RowVersion?: string | null
      ZOI?: string | null
      EOR?: string | null
      PdfBytesBase64?: string | null
      Notes?: string | null
    }>("GET", `/issuedinvoices/${String(invoiceId)}`)

    return {
      invoiceId:
        typeof detail.IssuedInvoiceId === "number"
          ? detail.IssuedInvoiceId
          : invoiceId,
      invoiceNumber: detail.InvoiceNumber ?? String(invoiceId),
      status: detail.Status ?? null,
      rowVersion: detail.RowVersion ?? null,
      zoi: detail.ZOI ?? null,
      eor: detail.EOR ?? null,
      pdfBase64:
        typeof detail.PdfBytesBase64 === "string" &&
        detail.PdfBytesBase64.trim().length > 0
          ? detail.PdfBytesBase64
          : null,
      notes: detail.Notes ?? null,
    }
  }

  /**
   * Looks up an existing issued/draft invoice in Minimax by the deterministic
   * `[ref:<externalRef>]` marker written into `Notes` at creation time.
   * Note: Minimax's list endpoint ignores `SearchString` and omits `Notes`, so
   * when no inline match is present we sequentially inspect recent candidates
   * via `GET /issuedinvoices/{id}` (sorted by `IssuedInvoiceId` desc, cap 25).
   */
  async findIssuedInvoiceByExternalRef(
    externalRef: string
  ): Promise<MinimaxLookupInvoiceResult | null> {
    const cleanRef = externalRef.trim()
    if (!this.enabled || !cleanRef) {
      return null
    }
    const marker = `[ref:${cleanRef}]`
    const res = await this.requestJson<{
      Rows?: {
        IssuedInvoiceId?: number
        InvoiceNumber?: string | null
        Status?: string | null
        ZOI?: string | null
        EOR?: string | null
        PdfBytesBase64?: string | null
        Notes?: string | null
      }[]
    }>(
      "GET",
      `/issuedinvoices?PageSize=50&SearchString=${encodeURIComponent(marker)}`
    )
    const rows = res.Rows ?? []
    const inlineMatch = rows.find(
      (r) =>
        typeof r.IssuedInvoiceId === "number" &&
        typeof r.Notes === "string" &&
        r.Notes.includes(marker)
    )
    if (inlineMatch && typeof inlineMatch.IssuedInvoiceId === "number") {
      return {
        invoiceId: inlineMatch.IssuedInvoiceId,
        invoiceNumber:
          inlineMatch.InvoiceNumber ?? String(inlineMatch.IssuedInvoiceId),
        status: inlineMatch.Status ?? null,
        zoi: inlineMatch.ZOI ?? null,
        eor: inlineMatch.EOR ?? null,
        pdfBase64: inlineMatch.PdfBytesBase64 ?? null,
        notes: inlineMatch.Notes ?? null,
      }
    }

    // Fallback: Minimax list endpoint omits `Notes` and ignores `SearchString`.
    // Inspect the newest candidates sequentially (never Promise.all) to avoid 503.
    const candidates = rows
      .filter(
        (r): r is typeof r & { IssuedInvoiceId: number } =>
          typeof r.IssuedInvoiceId === "number" &&
          r.IssuedInvoiceId > 0 &&
          typeof r.Notes !== "string"
      )
      .sort((a, b) => b.IssuedInvoiceId - a.IssuedInvoiceId)
      .slice(0, 25)

    for (const candidate of candidates) {
      const detail = await this.getIssuedInvoice(candidate.IssuedInvoiceId)
      if (detail?.notes?.includes(marker)) {
        return detail
      }
    }

    return null
  }

  /**
   * Generates/fetches the PDF for an issued invoice via
   * `PUT /issuedinvoices/{id}/actions/generatepdf?rowVersion=...`, unwrapping
   * Minimax's `{ Data: { AttachmentData }, ValidationMessages }` envelope.
   */
  async generateIssuedInvoicePdf(
    invoiceId: number,
    rowVersion?: string | null
  ): Promise<string | null> {
    if (!this.enabled || !Number.isSafeInteger(invoiceId) || invoiceId <= 0) {
      return null
    }
    const rv = await this.resolveIssuedInvoiceRowVersion(
      invoiceId,
      rowVersion,
      "issued invoice"
    )
    const raw = await this.requestJson<Record<string, unknown>>(
      "PUT",
      `/issuedinvoices/${String(invoiceId)}/actions/generatepdf?rowVersion=${encodeURIComponent(rv)}`
    )
    const data = unwrapMinimaxDataEnvelope<Record<string, unknown>>(raw)

    return extractMinimaxPdfBase64(data)
  }

  /**
   * Read-only fetch of an existing issued invoice to retrieve `PdfBytesBase64`
   * when a list lookup omitted the PDF bytes (safe on retry; never re-issues).
   */
  async fetchIssuedInvoicePdfBase64(invoiceId: number): Promise<string | null> {
    const detail = await this.getIssuedInvoice(invoiceId)
    if (detail?.pdfBase64) {
      return detail.pdfBase64
    }
    if (!detail) {
      return null
    }

    return this.generateIssuedInvoicePdf(invoiceId, detail.rowVersion)
  }

  /**
   * Resumes fiscalization (`issueAndGeneratepdf`) on an already-created draft
   * invoice (`Status === "O"`) without creating a duplicate invoice.
   */
  async issueExistingInvoiceAndFiscalize(input: {
    invoiceId: number
    paymentMethod: "card" | "bank_transfer"
    fallbackInvoiceNumber?: string
    rowVersion?: string | null
  }): Promise<MinimaxIssuePdfResult> {
    if (!this.enabled) {
      throw new Error(
        "MinimaxClient.issueExistingInvoiceAndFiscalize requires enabled Minimax client"
      )
    }
    this.assertLiveFiscalizationAllowed("issueAndGeneratepdf")
    const rowVersion = await this.resolveIssuedInvoiceRowVersion(
      input.invoiceId,
      input.rowVersion,
      "issued invoice"
    )
    const rvQuery = `?rowVersion=${encodeURIComponent(rowVersion)}`
    const issuedRaw = await this.requestJson<Record<string, unknown>>(
      "PUT",
      `/issuedinvoices/${String(input.invoiceId)}/actions/issueAndGeneratepdf${rvQuery}`
    )
    const issued = unwrapMinimaxDataEnvelope<{
      IssuedInvoiceId?: number
      InvoiceNumber?: string | number
      Status?: string
      ZOI?: string
      EOR?: string
      PdfBytesBase64?: string
      AttachmentData?: string
    }>(issuedRaw)

    const verified = await this.verifyIssuedEorGate({
      invoiceId: input.invoiceId,
      paymentMethod: input.paymentMethod,
      status: issued.Status,
      eorCode: issued.EOR,
    })

    return {
      mode: "live",
      invoiceId: input.invoiceId,
      invoiceNumber:
        issued.InvoiceNumber !== undefined && issued.InvoiceNumber !== null
          ? String(issued.InvoiceNumber)
          : (input.fallbackInvoiceNumber ?? String(input.invoiceId)),
      zoi: issued.ZOI ?? verified.zoi ?? null,
      eor: issued.EOR ?? verified.eor ?? null,
      pdfBase64: extractMinimaxPdfBase64(issued as Record<string, unknown>),
      customerCode: "",
    }
  }

  /**
   * Creates an unissued draft invoice (`Osnutek`) via `POST /issuedinvoices` ONLY.
   * Never calls `issueAndGeneratepdf`, never attaches FURS premises/registers,
   * and never runs `assertZdavprEorGate`. Safe for test orgs (e.g. `246370`).
   */
  async addDraftIssuedInvoice(input: {
    payload: NonVatInvoicePayload
    customerId?: number | null
    paymentMethod?: "card" | "bank_transfer"
    invoiceType?: "R" | "P"
    templateType?: MinimaxReportTemplateType
    buyerAddress?: string | null
    buyerPostalCode?: string | null
    buyerCity?: string | null
    buyerCountryCode?: string | null
    externalRef?: string | null
    alreadyPaid?: "D" | "N"
  }): Promise<MinimaxDraftInvoiceResult> {
    if (!this.enabled) {
      throw new Error(
        "MinimaxClient.addDraftIssuedInvoice requires enabled Minimax client"
      )
    }
    if (!this.config.orgId) {
      throw new Error(
        "MinimaxClient.addDraftIssuedInvoice requires MINIMAX_ORG_ID"
      )
    }
    assertNonVatInvoicePayload(input.payload)

    const resolvedCustomer =
      typeof input.customerId === "number" && input.customerId > 0
        ? {
            customerId: input.customerId,
            customerCode:
              input.payload.customerTaxNumber ?? GENERIC_B2C_CUSTOMER_CODE,
          }
        : await this.resolveCustomer({
            taxNumber: input.payload.customerTaxNumber,
            customerName: input.payload.customerName,
            address: input.buyerAddress,
            postalCode: input.buyerPostalCode,
            city: input.buyerCity,
            countryCode: input.buyerCountryCode,
          })

    const templateType =
      input.templateType ??
      (input.invoiceType === "P"
        ? "PR"
        : input.paymentMethod === "bank_transfer"
          ? "UP"
          : "IR")
    // Sequential cold-cache lookups prevent Minimax HTTP 503 concurrency bursts.
    const reportTemplateId = await this.resolveReportTemplateId(templateType)
    const currencyId = await this.resolveCurrencyId("EUR")
    const vatRateId = await this.resolveVatRateId("N")
    const countryId = await this.resolveCountryId(
      input.buyerCountryCode?.trim() || "SI"
    )
    const paymentMethodId = input.paymentMethod
      ? await this.resolvePaymentMethodId(
          input.paymentMethod === "card" ? "K" : "T"
        )
      : null

    const resolvedRows: {
      Item: { ID: number }
      ItemName: string
      Quantity: number
      UnitOfMeasurement: string
      Price: number
      VATPercent: number
      VatRate: { ID: number }
    }[] = []
    for (const line of input.payload.lines) {
      const normalized = normalizeMinimaxInvoiceLine(line)
      const item = await this.resolveItem({
        code: line.sku,
        name: line.description,
        priceEur: normalized.price,
        currencyCode: "EUR",
        vatRateId,
      })

      resolvedRows.push({
        Item: { ID: item.itemId },
        ItemName: line.description,
        Quantity: normalized.quantity,
        UnitOfMeasurement: "kos",
        Price: normalized.price,
        VATPercent: 0,
        VatRate: { ID: vatRateId },
      })
    }

    const invoiceDate = input.payload.issuedAt.slice(0, 10)
    const invoicePayload: Record<string, unknown> = {
      Customer: resolvedCustomer.customerId
        ? { ID: resolvedCustomer.customerId }
        : { Code: resolvedCustomer.customerCode },
      DateIssued: invoiceDate,
      DateTransaction: invoiceDate,
      DateDue: invoiceDate,
      AddresseeName: input.payload.customerName?.trim() || "Končni kupec",
      AddresseeAddress: input.buyerAddress?.trim() || "Neznan",
      AddresseePostalCode: input.buyerPostalCode?.trim() || "1000",
      AddresseeCity: input.buyerCity?.trim() || "Ljubljana",
      AddresseeCountry: { ID: countryId },
      Currency: { ID: currencyId },
      InvoiceType: input.invoiceType ?? "R",
      IssuedInvoiceReportTemplate: { ID: reportTemplateId },
      PricesOnInvoice: "N",
      Notes: formatMinimaxInvoiceNotes(
        input.payload.taxClause,
        input.externalRef
      ),
      IssuedInvoiceRows: resolvedRows,
    }
    if (paymentMethodId !== null) {
      const alreadyPaid: "D" | "N" =
        input.alreadyPaid ?? (input.invoiceType === "P" ? "N" : "D")
      invoicePayload.IssuedInvoicePaymentMethods = [
        {
          PaymentMethod: { ID: paymentMethodId },
          Amount: Math.max(0, Number(input.payload.totalEur.toFixed(2))),
          AlreadyPaid: alreadyPaid,
        },
      ]
    }

    const created = await this.requestJsonWithLocation<{
      IssuedInvoiceId?: number
    }>("POST", "/issuedinvoices", invoicePayload)

    const invoiceId =
      typeof created.data.IssuedInvoiceId === "number"
        ? created.data.IssuedInvoiceId
        : created.locationId
    if (!invoiceId) {
      throw new Error(
        "Minimax draft POST /issuedinvoices did not return IssuedInvoiceId"
      )
    }

    return {
      mode: "draft",
      invoiceId,
      invoiceNumber: input.payload.invoiceNumber,
      minimaxOrgId: this.config.orgId,
      customerCode: resolvedCustomer.customerCode,
    }
  }

  async addIssuedInvoiceAndFiscalize(input: {
    payload: NonVatInvoicePayload
    paymentMethod: "card" | "bank_transfer"
    isTestMode?: boolean
    customerId?: number | null
    invoiceType?: "R" | "P"
    templateType?: MinimaxReportTemplateType
    buyerAddress?: string | null
    buyerPostalCode?: string | null
    buyerCity?: string | null
    buyerCountryCode?: string | null
    externalRef?: string | null
    alreadyPaid?: "D" | "N"
    onInvoiceCreated?: (info: {
      invoiceId: number
      minimaxOrgId: string
    }) => Promise<void>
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
    this.assertLiveFiscalizationAllowed("issueAndGeneratepdf")
    assertNonVatInvoicePayload(input.payload)

    const numberingId =
      input.paymentMethod === "card"
        ? this.config.numberingIdFiscal
        : this.config.numberingIdSepa

    const resolvedCustomer =
      typeof input.customerId === "number" && input.customerId > 0
        ? {
            customerId: input.customerId,
            customerCode:
              input.payload.customerTaxNumber ?? GENERIC_B2C_CUSTOMER_CODE,
          }
        : await this.resolveCustomer({
            taxNumber: input.payload.customerTaxNumber,
            customerName: input.payload.customerName,
            address: input.buyerAddress,
            postalCode: input.buyerPostalCode,
            city: input.buyerCity,
            countryCode: input.buyerCountryCode,
          })

    const templateType =
      input.templateType ??
      (input.invoiceType === "P"
        ? "PR"
        : input.paymentMethod === "bank_transfer"
          ? "UP"
          : "IR")
    // Sequential cold-cache lookups prevent Minimax HTTP 503 concurrency bursts.
    const reportTemplateId = await this.resolveReportTemplateId(templateType)
    const currencyId = await this.resolveCurrencyId("EUR")
    const vatRateId = await this.resolveVatRateId("N")
    const countryId = await this.resolveCountryId(
      input.buyerCountryCode?.trim() || "SI"
    )
    const paymentMethodId = await this.resolvePaymentMethodId(
      input.paymentMethod === "card" ? "K" : "T"
    )

    const resolvedRows: {
      Item: { ID: number }
      ItemName: string
      Quantity: number
      UnitOfMeasurement: string
      Price: number
      VATPercent: number
      VatRate: { ID: number }
    }[] = []
    for (const line of input.payload.lines) {
      const normalized = normalizeMinimaxInvoiceLine(line)
      const item = await this.resolveItem({
        code: line.sku,
        name: line.description,
        priceEur: normalized.price,
        currencyCode: "EUR",
        vatRateId,
      })

      resolvedRows.push({
        Item: { ID: item.itemId },
        ItemName: line.description,
        Quantity: normalized.quantity,
        UnitOfMeasurement: "kos",
        Price: normalized.price,
        VATPercent: 0,
        VatRate: { ID: vatRateId },
      })
    }

    const invoiceDate = input.payload.issuedAt.slice(0, 10)
    const invoicePayload: Record<string, unknown> = {
      Customer: resolvedCustomer.customerId
        ? { ID: resolvedCustomer.customerId }
        : { Code: resolvedCustomer.customerCode },
      DateIssued: invoiceDate,
      DateTransaction: invoiceDate,
      DateDue: invoiceDate,
      AddresseeName: input.payload.customerName?.trim() || "Končni kupec",
      AddresseeAddress: input.buyerAddress?.trim() || "Neznan",
      AddresseePostalCode: input.buyerPostalCode?.trim() || "1000",
      AddresseeCity: input.buyerCity?.trim() || "Ljubljana",
      AddresseeCountry: { ID: countryId },
      Currency: { ID: currencyId },
      InvoiceType: input.invoiceType ?? "R",
      IssuedInvoiceReportTemplate: { ID: reportTemplateId },
      PricesOnInvoice: "N",
      DocumentNumbering: numberingId ? { ID: Number(numberingId) } : undefined,
      Employee:
        input.paymentMethod === "card" && this.config.employeeId
          ? { ID: Number(this.config.employeeId) }
          : undefined,
      Notes: formatMinimaxInvoiceNotes(
        input.payload.taxClause,
        input.externalRef
      ),
      IssuedInvoiceRows: resolvedRows,
    }
    if (paymentMethodId !== null) {
      const alreadyPaid: "D" | "N" =
        input.alreadyPaid ?? (input.invoiceType === "P" ? "N" : "D")
      invoicePayload.IssuedInvoicePaymentMethods = [
        {
          PaymentMethod: { ID: paymentMethodId },
          Amount: Math.max(0, Number(input.payload.totalEur.toFixed(2))),
          AlreadyPaid: alreadyPaid,
        },
      ]
    }

    const created = await this.requestJsonWithLocation<{
      IssuedInvoiceId?: number
      RowVersion?: string | null
    }>("POST", "/issuedinvoices", invoicePayload)

    const invoiceId =
      typeof created.data.IssuedInvoiceId === "number"
        ? created.data.IssuedInvoiceId
        : created.locationId
    if (!invoiceId) {
      throw new Error("Minimax AddIssuedInvoice did not return IssuedInvoiceId")
    }

    if (input.onInvoiceCreated) {
      await input.onInvoiceCreated({
        invoiceId,
        minimaxOrgId: this.config.orgId,
      })
    }

    const createdRowVersion = await this.resolveIssuedInvoiceRowVersion(
      invoiceId,
      created.data.RowVersion,
      "issued invoice"
    )
    const rvQuery = `?rowVersion=${encodeURIComponent(createdRowVersion)}`
    const issuedRaw = await this.requestJson<Record<string, unknown>>(
      "PUT",
      `/issuedinvoices/${String(invoiceId)}/actions/issueAndGeneratepdf${rvQuery}`
    )
    const issued = unwrapMinimaxDataEnvelope<{
      IssuedInvoiceId?: number
      InvoiceNumber?: string | number
      Status?: string
      ZOI?: string
      EOR?: string
      PdfBytesBase64?: string
      AttachmentData?: string
    }>(issuedRaw)

    const verified = await this.verifyIssuedEorGate({
      invoiceId,
      paymentMethod: input.paymentMethod,
      status: issued.Status,
      eorCode: issued.EOR,
    })

    return {
      mode: "live",
      invoiceId,
      invoiceNumber:
        issued.InvoiceNumber !== undefined && issued.InvoiceNumber !== null
          ? String(issued.InvoiceNumber)
          : input.payload.invoiceNumber,
      zoi: issued.ZOI ?? verified.zoi ?? null,
      eor: issued.EOR ?? verified.eor ?? null,
      pdfBase64: extractMinimaxPdfBase64(issued as Record<string, unknown>),
      customerCode: resolvedCustomer.customerCode,
    }
  }

  async copyToCreditNote(input: {
    originalInvoiceId: number
    paymentMethod: "card" | "bank_transfer"
    isTestMode?: boolean
    refundAmountEur?: number | null
    originalTotalEur?: number | null
    isFullRefund?: boolean
    reason?: string | null
    rowVersion?: string | null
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
        zoi: null,
        eor: null,
        pdfBase64: null,
      }
    }

    this.assertLiveFiscalizationAllowed("copyToCreditNote/issueAndGeneratepdf")

    const originalRowVersion = await this.resolveIssuedInvoiceRowVersion(
      input.originalInvoiceId,
      input.rowVersion,
      "original invoice"
    )
    const originalRvQuery = `?rowVersion=${encodeURIComponent(originalRowVersion)}`
    const resRaw = await this.requestJson<Record<string, unknown>>(
      "PUT",
      `/issuedinvoices/${String(input.originalInvoiceId)}/actions/copytocreditnote${originalRvQuery}`,
      numberingId ? { DocumentNumbering: { ID: Number(numberingId) } } : {}
    )
    const res = unwrapMinimaxDataEnvelope<{
      IssuedInvoiceId?: number
      InvoiceNumber?: string | number
      RowVersion?: string | null
    }>(resRaw)

    const creditNoteInvoiceId =
      typeof res.IssuedInvoiceId === "number" ? res.IssuedInvoiceId : null
    let creditNoteNumber =
      res.InvoiceNumber !== undefined && res.InvoiceNumber !== null
        ? String(res.InvoiceNumber)
        : null
    let creditNoteRowVersion = res.RowVersion?.trim() || null

    const isPartialRefund =
      input.isFullRefund === false &&
      typeof input.refundAmountEur === "number" &&
      input.refundAmountEur > 0 &&
      (typeof input.originalTotalEur !== "number" ||
        input.originalTotalEur <= 0 ||
        input.refundAmountEur < input.originalTotalEur - 0.005)

    const configuredDpTemplateId = this.config.reportTemplateIdDp?.trim()
      ? Number(this.config.reportTemplateIdDp.trim())
      : null
    const dpTemplateId =
      configuredDpTemplateId !== null &&
      Number.isSafeInteger(configuredDpTemplateId) &&
      configuredDpTemplateId > 0
        ? configuredDpTemplateId
        : null

    if (
      creditNoteInvoiceId !== null &&
      (isPartialRefund || dpTemplateId !== null)
    ) {
      const draft = await this.requestJson<Record<string, unknown>>(
        "GET",
        `/issuedinvoices/${String(creditNoteInvoiceId)}`
      )
      if (
        !creditNoteRowVersion &&
        typeof draft.RowVersion === "string" &&
        draft.RowVersion.trim()
      ) {
        creditNoteRowVersion = draft.RowVersion.trim()
      }
      const updatedDraft: Record<string, unknown> = {
        ...draft,
      }
      if (dpTemplateId !== null) {
        updatedDraft.IssuedInvoiceReportTemplate = { ID: dpTemplateId }
      }
      let shouldPutDraft = dpTemplateId !== null

      const ensuredNotes = ensureNonVatClauseInNotes(draft.Notes)
      if (ensuredNotes.changed) {
        updatedDraft.Notes = ensuredNotes.notes
        shouldPutDraft = true
      }

      if (isPartialRefund) {
        const existingRows = Array.isArray(draft.IssuedInvoiceRows)
          ? (draft.IssuedInvoiceRows as Record<string, unknown>[])
          : []
        const targetRefundAbs = Math.abs(
          Number((input.refundAmountEur ?? 0).toFixed(2))
        )
        if (existingRows.length > 0) {
          const firstRow = existingRows[0]!
          const adjustedRow: Record<string, unknown> = {
            ...firstRow,
            Quantity: -1,
            Price: targetRefundAbs,
            ItemName:
              typeof input.reason === "string" && input.reason.trim()
                ? `Delni dobropis: ${input.reason.trim()}`
                : typeof firstRow.ItemName === "string"
                  ? `Delni dobropis: ${firstRow.ItemName}`
                  : "Delni dobropis",
          }
          const existingPaymentMethods = Array.isArray(
            draft.IssuedInvoicePaymentMethods
          )
            ? (
                draft.IssuedInvoicePaymentMethods as Record<string, unknown>[]
              ).map((pm, idx) =>
                idx === 0
                  ? { ...pm, Amount: targetRefundAbs, AlreadyPaid: "D" }
                  : pm
              )
            : undefined
          updatedDraft.IssuedInvoiceRows = [adjustedRow]
          if (existingPaymentMethods) {
            updatedDraft.IssuedInvoicePaymentMethods = existingPaymentMethods
          }
          shouldPutDraft = true
        }
      }

      if (shouldPutDraft) {
        const putRes = await this.requestJson<{ RowVersion?: string | null }>(
          "PUT",
          `/issuedinvoices/${String(creditNoteInvoiceId)}`,
          updatedDraft
        )
        if (putRes?.RowVersion?.trim()) {
          creditNoteRowVersion = putRes.RowVersion.trim()
        } else {
          const refreshedDraft = await this.requestJson<{
            RowVersion?: string | null
          }>("GET", `/issuedinvoices/${String(creditNoteInvoiceId)}`)
          const refreshedRowVersion = refreshedDraft?.RowVersion?.trim()
          if (!refreshedRowVersion) {
            throw new Error(
              `Minimax credit note ${String(creditNoteInvoiceId)} missing RowVersion after PUT and fallback GET`
            )
          }
          creditNoteRowVersion = refreshedRowVersion
        }
      }
    }

    let zoi: string | null = null
    let eor: string | null = null
    let pdfBase64: string | null = null
    if (creditNoteInvoiceId !== null) {
      this.assertLiveFiscalizationAllowed("issueAndGeneratepdf")
      creditNoteRowVersion = await this.resolveIssuedInvoiceRowVersion(
        creditNoteInvoiceId,
        creditNoteRowVersion,
        "credit note"
      )
      let issuedRaw: Record<string, unknown>
      try {
        issuedRaw = await this.requestJson<Record<string, unknown>>(
          "PUT",
          `/issuedinvoices/${String(creditNoteInvoiceId)}/actions/issueAndGeneratepdf?rowVersion=${encodeURIComponent(creditNoteRowVersion)}`
        )
      } catch (err) {
        if (!isNonFiscalPaymentMethodConflict(err)) {
          throw err
        }
        creditNoteRowVersion =
          await this.clearPaymentMethodsAndRefetchRowVersion(
            creditNoteInvoiceId
          )
        issuedRaw = await this.requestJson<Record<string, unknown>>(
          "PUT",
          `/issuedinvoices/${String(creditNoteInvoiceId)}/actions/issueAndGeneratepdf?rowVersion=${encodeURIComponent(creditNoteRowVersion)}`
        )
      }
      const issued = unwrapMinimaxDataEnvelope<{
        IssuedInvoiceId?: number
        InvoiceNumber?: string | number
        Status?: string
        ZOI?: string
        EOR?: string
        PdfBytesBase64?: string
        AttachmentData?: string
      }>(issuedRaw)
      const verified = await this.verifyIssuedEorGate({
        invoiceId: creditNoteInvoiceId,
        paymentMethod: input.paymentMethod,
        status: issued.Status,
        eorCode: issued.EOR,
      })
      creditNoteNumber =
        issued.InvoiceNumber !== undefined && issued.InvoiceNumber !== null
          ? String(issued.InvoiceNumber)
          : creditNoteNumber
      zoi = issued.ZOI ?? verified.zoi ?? null
      eor = issued.EOR ?? verified.eor ?? null
      pdfBase64 = extractMinimaxPdfBase64(issued as Record<string, unknown>)
    }

    return {
      mode: "live",
      creditNoteInvoiceId,
      creditNoteNumber,
      numberingId: numberingId || null,
      zoi,
      eor,
      pdfBase64,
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
