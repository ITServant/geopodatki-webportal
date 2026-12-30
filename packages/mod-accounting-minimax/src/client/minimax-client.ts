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
}

export class MinimaxClient {
  private readonly enabled: boolean
  private readonly config: MinimaxLiveConfig
  private readonly tokenManager: MinimaxTokenManager | null
  private readonly fetchFn: typeof fetch
  private readonly sql?: AccountingSqlExecutor
  private readonly currencyIdCache = new Map<string, number>()
  private readonly vatRateIdCache = new Map<string, number>()
  private readonly countryIdCache = new Map<string, number>()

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
    const base = normalizeMinimaxApiBaseUrl(this.config.baseUrl)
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
      throw new MinimaxHttpError(
        `Minimax API ${method} ${orgRelativePath} failed (${String(res.status)}): ${errText.slice(0, 240)}`,
        { status: res.status, method, path: orgRelativePath }
      )
    }

    return (await res.json()) as T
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
    if (!cleanTax && subjectToVat === "N") {
      return { customerId: null, customerCode: GENERIC_B2C_CUSTOMER_CODE }
    }
    const vatId = normalizeVatIdentificationNumber(
      input.vatIdentificationNumber || input.taxNumber,
      countryCode
    )
    if (subjectToVat === "D" && !vatId) {
      throw new Error(
        "Minimax B2B customer (SubjectToVAT='D') requires VATIdentificationNumber"
      )
    }
    const customerCode = cleanTax || vatId.replace(/^[A-Z]{2}/, "")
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

    const [countryId, currencyId] = await Promise.all([
      this.resolveCountryId(countryCode),
      this.resolveCurrencyId("EUR"),
    ])

    const payload: Record<string, unknown> = {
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
    if (subjectToVat === "D") {
      payload.VATIdentificationNumber = vatId
    }

    const created = await this.requestJson<{ CustomerId?: number }>(
      "POST",
      "/customers",
      payload
    )

    return {
      customerId:
        typeof created.CustomerId === "number" ? created.CustomerId : null,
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

    const created = await this.requestJson<{ ItemId?: number }>(
      "POST",
      "/items",
      payload
    )
    if (typeof created.ItemId !== "number") {
      throw new TypeError(
        `Minimax POST /items did not return ItemId for ${code}`
      )
    }

    return { itemId: created.ItemId, code }
  }

  async resolveIssuedInvoiceReportTemplateId(): Promise<number> {
    if (this.config.reportTemplateIdIr) {
      const parsed = Number(this.config.reportTemplateIdIr)
      if (Number.isSafeInteger(parsed) && parsed > 0) {
        return parsed
      }
    }

    const res = await this.requestJson<{
      Rows?: {
        ReportTemplateId?: number
        DisplayType?: string
        Default?: string
      }[]
    }>("GET", "/report-templates?pageSize=100")
    const rows = res.Rows ?? []
    const match =
      rows.find((r) => r.DisplayType === "IR" && r.Default === "D") ??
      rows.find((r) => r.DisplayType === "IR")
    if (typeof match?.ReportTemplateId !== "number") {
      throw new TypeError(
        "Minimax report template with DisplayType='IR' not found for issued invoice"
      )
    }

    return match.ReportTemplateId
  }

  /**
   * Looks up an existing issued/draft invoice in Minimax by the deterministic
   * `[ref:<externalRef>]` marker written into `Notes` at creation time.
   * Returns `null` when disabled or when no exact marker match is found.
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
        InvoiceNumber?: string
        ZOI?: string | null
        EOR?: string | null
        PdfBytesBase64?: string | null
        Notes?: string | null
      }[]
    }>(
      "GET",
      `/issuedinvoices?pageSize=25&searchString=${encodeURIComponent(marker)}`
    )
    const rows = res.Rows ?? []
    const match = rows.find(
      (r) =>
        typeof r.IssuedInvoiceId === "number" &&
        typeof r.Notes === "string" &&
        r.Notes.includes(marker)
    )
    if (!match || typeof match.IssuedInvoiceId !== "number") {
      return null
    }

    return {
      invoiceId: match.IssuedInvoiceId,
      invoiceNumber: match.InvoiceNumber ?? String(match.IssuedInvoiceId),
      zoi: match.ZOI ?? null,
      eor: match.EOR ?? null,
      pdfBase64: match.PdfBytesBase64 ?? null,
      notes: match.Notes ?? null,
    }
  }

  /**
   * Read-only fetch of an existing issued invoice to retrieve `PdfBytesBase64`
   * when a list lookup omitted the PDF bytes (safe on retry; never re-issues).
   */
  async fetchIssuedInvoicePdfBase64(invoiceId: number): Promise<string | null> {
    if (!this.enabled || !Number.isSafeInteger(invoiceId) || invoiceId <= 0) {
      return null
    }
    const detail = await this.requestJson<{
      PdfBytesBase64?: string | null
    }>("GET", `/issuedinvoices/${String(invoiceId)}`)

    return typeof detail.PdfBytesBase64 === "string" &&
      detail.PdfBytesBase64.trim().length > 0
      ? detail.PdfBytesBase64
      : null
  }

  /**
   * Creates an unissued draft invoice (`Osnutek`) via `POST /issuedinvoices` ONLY.
   * Never calls `issueAndGeneratepdf`, never attaches FURS premises/registers,
   * and never runs `assertZdavprEorGate`. Safe for test orgs (e.g. `246370`).
   */
  async addDraftIssuedInvoice(input: {
    payload: NonVatInvoicePayload
    customerId?: number | null
    externalRef?: string | null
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

    const reportTemplateId = await this.resolveIssuedInvoiceReportTemplateId()
    const resolvedRows: {
      Item: { ID: number }
      ItemName: string
      Quantity: number
      Price: number
      VATPercent: number
      VatRate: { Code: string }
    }[] = []
    for (const line of input.payload.lines) {
      const normalized = normalizeMinimaxInvoiceLine(line)
      const item = await this.resolveItem({
        code: line.sku,
        name: line.description,
        priceEur: normalized.price,
        currencyCode: "EUR",
        vatRateCode: "N",
      })

      resolvedRows.push({
        Item: { ID: item.itemId },
        ItemName: line.description,
        Quantity: normalized.quantity,
        Price: normalized.price,
        VATPercent: 0,
        VatRate: { Code: "N" },
      })
    }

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
        InvoiceType: "R",
        IssuedInvoiceReportTemplate: { ID: reportTemplateId },
        Notes: formatMinimaxInvoiceNotes(
          input.payload.taxClause,
          input.externalRef
        ),
        IssuedInvoiceRows: resolvedRows,
      }
    )

    const invoiceId =
      typeof created.IssuedInvoiceId === "number"
        ? created.IssuedInvoiceId
        : null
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
      customerCode:
        input.payload.customerTaxNumber ?? GENERIC_B2C_CUSTOMER_CODE,
    }
  }

  async addIssuedInvoiceAndFiscalize(input: {
    payload: NonVatInvoicePayload
    paymentMethod: "card" | "bank_transfer"
    isTestMode?: boolean
    customerId?: number | null
    externalRef?: string | null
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
    if (this.config.draftOnly || this.config.minimaxEnv === "test") {
      throw new Error(
        "Safety guard: issueAndGeneratepdf is blocked when MINIMAX_DRAFT_ONLY=true or MINIMAX_ENV=test"
      )
    }
    assertNonVatInvoicePayload(input.payload)

    const numberingId =
      input.paymentMethod === "card"
        ? this.config.numberingIdFiscal
        : this.config.numberingIdSepa

    const reportTemplateId = await this.resolveIssuedInvoiceReportTemplateId()
    const resolvedRows: {
      Item: { ID: number }
      ItemName: string
      Quantity: number
      Price: number
      VATPercent: number
      VatRate: { Code: string }
    }[] = []
    for (const line of input.payload.lines) {
      const normalized = normalizeMinimaxInvoiceLine(line)
      const item = await this.resolveItem({
        code: line.sku,
        name: line.description,
        priceEur: normalized.price,
        currencyCode: "EUR",
        vatRateCode: "N",
      })

      resolvedRows.push({
        Item: { ID: item.itemId },
        ItemName: line.description,
        Quantity: normalized.quantity,
        Price: normalized.price,
        VATPercent: 0,
        VatRate: { Code: "N" },
      })
    }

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
        InvoiceType: "R",
        IssuedInvoiceReportTemplate: { ID: reportTemplateId },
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
        Notes: formatMinimaxInvoiceNotes(
          input.payload.taxClause,
          input.externalRef
        ),
        IssuedInvoiceRows: resolvedRows,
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
