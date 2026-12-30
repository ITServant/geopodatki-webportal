/**
 * Decoupled ERP connection boundary (blueprint §6).
 *
 * `mod-ops` and `apps/worker` interact with the legal-invoice / credit-note back
 * office SOLELY through `AccountingErpAdapter`. The Minimax provider
 * implementation lives in this package (blueprint §6.3); swapping to Vasco /
 * Čebelca / noop requires implementing only this interface with zero changes to
 * checkout, `markOrderPaid`, outbox workers or email flows.
 *
 * Sandbox / dry-run mode: when live Minimax credentials are absent
 * (`MINIMAX_ENABLED=false`, missing client id, or `MINIMAX_SANDBOX_MODE=true`)
 * every operation returns a DETERMINISTIC non-fiscalized reference
 * (`SEPA|WEB1|DOP-<YYYY>-<SHORTID6>`) with no network call, no token exchange
 * and no `accounting.invoice_sequence` write.
 *
 * Retention note (ZDDV-1 / SRS): legal `Račun` + `Dobropis` PDFs must be
 * retained for 10 years in an immutable archive (`invoices/<yyyy>/<n>.pdf`);
 * see `scripts/check-invoice-archive.mjs` for the verification check.
 */

import {
  assertMinimaxLiveConfig,
  type MinimaxLiveConfig,
} from "../client/minimax-auth.js"
import {
  buildMinimaxOrderCallPlan,
  evaluateMinimaxTier,
  MinimaxClient,
} from "../client/minimax-client.js"
import {
  allocateNextInvoiceNumber,
  type AccountingSqlExecutor,
} from "../db/schema.js"
import { NonVatInvoiceRenderer } from "../invoice/non-vat-renderer.js"

export type ErpProviderId = "minimax" | "vasco" | "cebelca" | "noop_sandbox"
export type ErpMode = "sandbox_noop" | "draft" | "live"
export type ErpRoutingTier = "tier_a_direct" | "tier_b_aggregate_posting"

export interface ErpBuyerSnapshot {
  legalName?: string | null
  taxNumber?: string | null
  /** Whether the BUYER is a VAT payer (defaults to inferred if omitted). Does NOT affect seller ECO-VIVO d.o.o. non-VAT invoice lines. */
  subjectToVat?: boolean | null
  address?: string | null
  postalCode?: string | null
  city?: string | null
  countryCode?: string | null
}

export interface ErpLineItem {
  sku: string
  description: string
  quantity: number
  unitPriceEur: number
}

export interface CanonicalInvoiceRequest {
  /** Local `ops.order_ext.order_id` — the deterministic external idempotency ref. */
  externalRef: string
  paymentMethod: "card" | "bank_transfer"
  /** Card/cash payments require FURS ZOI/EOR fiscalization (ZDavPR). */
  requiresFursFiscalization?: boolean
  amountChargedCents: number
  currency?: "EUR"
  nonVatClause?: string
  buyer?: ErpBuyerSnapshot
  lines: ErpLineItem[]
  isTestMode?: boolean
  /**
   * Called immediately after the ERP creates the external document (e.g.
   * `POST /issuedinvoices`), before any follow-up PDF/fiscalization/email step
   * that could fail and trigger a retry.
   */
  onExternalDocumentCreated?: (info: {
    externalDocumentId: string
    minimaxOrgId: string | null
    documentNumber: string
    mode: ErpMode
  }) => Promise<void>
}

export interface CanonicalCreditNoteRequest {
  externalRef: string
  originalExternalRef: string
  originalInvoiceNumber?: string | null
  /** ERP-side id of the original issued invoice (live `copytocreditnote`). */
  originalExternalDocumentId?: string | null
  paymentMethod: "card" | "bank_transfer"
  amountCents: number
  originalTotalCents?: number | null
  isFullRefund?: boolean
  reason?: string | null
  isTestMode?: boolean
}

export interface ErpIssuedDocument {
  providerId: ErpProviderId
  mode: ErpMode
  /** Provider-side document id (live Minimax IssuedInvoiceId or the local ref). */
  externalDocumentId: string
  /** Legal numbering authority — authoritative in live mode. */
  documentNumber: string
  zoi: string | null
  eor: string | null
  pdfBase64: string | null
  issuedAt: string
  status?: string | null
  minimaxOrgId?: string | null
  documentStage?: "draft" | "issued" | "sandbox"
  /** Exact env/config reason when mode === "sandbox_noop". */
  sandboxReason?: string | null
  routing?: {
    tier: ErpRoutingTier
    customerCode: string
  }
}

export interface AccountingErpAdapter {
  readonly providerId: ErpProviderId
  /** true when the adapter is running dry-run without live ERP credentials. */
  readonly sandboxMode: boolean
  issueInvoice: (input: CanonicalInvoiceRequest) => Promise<ErpIssuedDocument>
  issueCreditNote: (
    input: CanonicalCreditNoteRequest
  ) => Promise<ErpIssuedDocument>
  /** Looks up an already-created document by externalRef to prevent double-issuance on retries/webhooks. */
  lookupByExternalRef?: (
    externalRef: string
  ) => Promise<ErpIssuedDocument | null>
  /** Read-only fallback to fetch PDF bytes for an already-issued document when lookup omitted them. */
  fetchInvoicePdfBase64?: (externalDocumentId: string) => Promise<string | null>
  /**
   * Resumes live fiscalization on an already-created Minimax invoice/draft
   * (`GET /issuedinvoices/{id}`, calling `issueAndGeneratepdf` if still `Status="O"`).
   */
  resumeExistingInvoice?: (input: {
    externalDocumentId: string
    paymentMethod: "card" | "bank_transfer"
    fallbackDocumentNumber?: string | null
  }) => Promise<ErpIssuedDocument>
  /** Returns the PDF captured at issuance (live `issueAndGeneratepdf` / seeded store). */
  getInvoicePdf: (
    externalDocumentId: string
  ) => Promise<null | { pdfBytes: Uint8Array }>
  healthCheck: () => Promise<{ ok: boolean; detail?: string }>
}

function sandboxReference(
  series: "WEB1" | "SEPA" | "DOP",
  externalRef: string,
  fiscalYear: number
): string {
  return `${series}-${String(fiscalYear)}-${externalRef
    .replaceAll("-", "")
    .slice(0, 6)
    .toUpperCase()}`
}

/** Minimal node `Buffer` typing for base64 -> bytes (this package is @types/node-free). */
declare const Buffer: {
  from: (data: string, encoding: "base64") => Uint8Array
}

function base64ToBytes(base64: string): Uint8Array {
  return Buffer.from(base64, "base64")
}

export class MinimaxErpAdapter implements AccountingErpAdapter {
  private readonly config: MinimaxLiveConfig
  private readonly client: MinimaxClient
  private readonly renderer = new NonVatInvoiceRenderer()
  private readonly sql?: AccountingSqlExecutor
  private readonly pdfStore: Map<string, Uint8Array>
  private readonly env: Record<string, string | undefined>

  readonly providerId: ErpProviderId = "minimax"
  readonly sandboxMode: boolean

  constructor(options?: {
    config?: MinimaxLiveConfig
    fetchFn?: typeof fetch
    sql?: AccountingSqlExecutor
    env?: Record<string, string | undefined>
    pdfStore?: Map<string, Uint8Array>
  }) {
    this.env =
      options?.env ??
      (globalThis as { process?: { env?: Record<string, string | undefined> } })
        .process?.env ??
      {}
    this.config = options?.config ?? assertMinimaxLiveConfig(this.env)
    this.sandboxMode =
      this.env.MINIMAX_SANDBOX_MODE === "true" ||
      !this.config.enabled ||
      !this.config.clientId
    this.sql = options?.sql
    this.pdfStore = options?.pdfStore ?? new Map<string, Uint8Array>()
    this.client = new MinimaxClient({
      enabled: !this.sandboxMode,
      config: this.config,
      fetchFn: options?.fetchFn,
      sql: this.sql,
    })
  }

  private log(
    level: "info" | "warn",
    msg: string,
    meta: Record<string, unknown>
  ): void {
    if (level === "warn") {
      console.warn(`[mod-accounting-minimax] ${msg}`, meta)
    } else {
      console.info(`[mod-accounting-minimax] ${msg}`, meta)
    }
  }

  async issueInvoice(
    input: CanonicalInvoiceRequest
  ): Promise<ErpIssuedDocument> {
    const canCreateDraft =
      !this.sandboxMode &&
      Boolean(this.config.orgId) &&
      (this.config.draftOnly ||
        (input.isTestMode === true && this.config.minimaxEnv === "test"))
    const sandbox =
      !canCreateDraft && (input.isTestMode === true || this.sandboxMode)
    const issuedAtDate = new Date()
    const currentYear = issuedAtDate.getFullYear()
    const series: "WEB1" | "SEPA" =
      input.paymentMethod === "card" ? "WEB1" : "SEPA"
    const buyerName = input.buyer?.legalName?.trim() || "Končni kupec"

    if (sandbox) {
      const reasons: string[] = []
      if (!this.config.enabled) {
        reasons.push("MINIMAX_ENABLED!==true")
      }
      if (this.env.MINIMAX_SANDBOX_MODE === "true") {
        reasons.push("MINIMAX_SANDBOX_MODE===true")
      }
      if (!this.config.clientId) {
        reasons.push("MINIMAX_CLIENT_ID missing")
      }
      if (!canCreateDraft) {
        if (!this.config.orgId) {
          reasons.push("MINIMAX_ORG_ID missing")
        }
        if (
          input.isTestMode === true &&
          !this.config.draftOnly &&
          this.config.minimaxEnv !== "test"
        ) {
          reasons.push("MINIMAX_DRAFT_ONLY!==true and MINIMAX_ENV!==test")
        }
      }
      const sandboxReason =
        reasons.length > 0 ? reasons.join(", ") : "sandbox_guard"
      const invoiceNumber = sandboxReference(
        series,
        input.externalRef,
        currentYear
      )
      this.log(
        "info",
        "ERP dry-run: deterministic non-fiscalized invoice reference (no provider call)",
        {
          providerId: this.providerId,
          mode: "sandbox_noop",
          invoiceNumber,
          sandboxReason,
        }
      )
      const payload = this.renderer.render({
        invoiceNumber,
        issuedAt: issuedAtDate.toISOString(),
        customerName: buyerName,
        customerTaxNumber: input.buyer?.taxNumber?.trim() || null,
        eorCode: null,
        lines: input.lines,
      })
      const plan = buildMinimaxOrderCallPlan(
        {
          ...payload,
          eorCode:
            input.paymentMethod === "card" ? "MINIMAX_SANDBOX_EOR" : null,
        },
        { paymentMethod: input.paymentMethod }
      )

      return {
        providerId: this.providerId,
        mode: "sandbox_noop",
        externalDocumentId: invoiceNumber,
        documentNumber: invoiceNumber,
        zoi: null,
        eor: null,
        pdfBase64: null,
        issuedAt: payload.issuedAt,
        documentStage: "sandbox",
        sandboxReason,
        routing: { tier: plan.tier, customerCode: plan.customerCode },
      }
    }

    if (canCreateDraft) {
      const draftNumber = sandboxReference(
        series,
        input.externalRef,
        currentYear
      )
      const taxNumber = input.buyer?.taxNumber?.trim() || null
      const payload = this.renderer.render({
        invoiceNumber: draftNumber,
        issuedAt: issuedAtDate.toISOString(),
        customerName: buyerName,
        customerTaxNumber: taxNumber,
        eorCode: null,
        lines: input.lines,
      })

      // Keep resolveCustomer active for test orgs (Locked Product Decision 3)
      const buyerSubjectToVat: "D" | "N" | undefined =
        input.buyer?.subjectToVat === false
          ? "N"
          : input.buyer?.subjectToVat === true
            ? "D"
            : undefined
      const customer = await this.client.resolveCustomer({
        taxNumber,
        subjectToVat: buyerSubjectToVat,
        customerName: buyerName,
        address: input.buyer?.address?.trim() || null,
        postalCode: input.buyer?.postalCode?.trim() || null,
        city: input.buyer?.city?.trim() || null,
        countryCode: input.buyer?.countryCode?.trim() || null,
      })

      const draft = await this.client.addDraftIssuedInvoice({
        payload,
        customerId: customer.customerId,
        paymentMethod: input.paymentMethod,
        buyerAddress: input.buyer?.address?.trim() || null,
        buyerPostalCode: input.buyer?.postalCode?.trim() || null,
        buyerCity: input.buyer?.city?.trim() || null,
        buyerCountryCode: input.buyer?.countryCode?.trim() || null,
        externalRef: input.externalRef,
      })

      if (input.onExternalDocumentCreated) {
        await input.onExternalDocumentCreated({
          externalDocumentId: String(draft.invoiceId),
          minimaxOrgId: draft.minimaxOrgId,
          documentNumber: draft.invoiceNumber,
          mode: "draft",
        })
      }

      // Drafts (Osnutek) are unissued and never fiscalized; do NOT call
      // buildMinimaxOrderCallPlan/assertZdavprEorGate for card payments here.
      const tier = evaluateMinimaxTier(0)

      return {
        providerId: this.providerId,
        mode: "draft",
        externalDocumentId: String(draft.invoiceId),
        documentNumber: draft.invoiceNumber,
        zoi: null,
        eor: null,
        pdfBase64: null,
        issuedAt: payload.issuedAt,
        minimaxOrgId: draft.minimaxOrgId,
        documentStage: "draft",
        routing: { tier, customerCode: customer.customerCode },
      }
    }

    if (!this.sql) {
      throw new Error(
        "MinimaxErpAdapter.issueInvoice requires an AccountingSqlExecutor in live mode (sequence + customer resolution)"
      )
    }

    const invoiceNumber = await allocateNextInvoiceNumber(
      this.sql,
      series,
      currentYear
    )
    const taxNumber = input.buyer?.taxNumber?.trim() || null
    const payload = this.renderer.render({
      invoiceNumber,
      issuedAt: issuedAtDate.toISOString(),
      customerName: buyerName,
      customerTaxNumber: taxNumber,
      eorCode: null,
      lines: input.lines,
    })

    // B2B tax-number customers are resolved/created inside the ERP; B2C uses the
    // generic non-VAT code — never the hardcoded name for B2B buyers.
    const buyerSubjectToVat: "D" | "N" | undefined =
      input.buyer?.subjectToVat === false
        ? "N"
        : input.buyer?.subjectToVat === true
          ? "D"
          : undefined
    const customer = await this.client.resolveCustomer({
      taxNumber,
      subjectToVat: buyerSubjectToVat,
      customerName: buyerName,
      address: input.buyer?.address?.trim() || null,
      postalCode: input.buyer?.postalCode?.trim() || null,
      city: input.buyer?.city?.trim() || null,
      countryCode: input.buyer?.countryCode?.trim() || null,
    })

    const result = await this.client.addIssuedInvoiceAndFiscalize({
      payload,
      paymentMethod: input.paymentMethod,
      isTestMode: false,
      customerId: customer.customerId,
      buyerAddress: input.buyer?.address?.trim() || null,
      buyerPostalCode: input.buyer?.postalCode?.trim() || null,
      buyerCity: input.buyer?.city?.trim() || null,
      buyerCountryCode: input.buyer?.countryCode?.trim() || null,
      externalRef: input.externalRef,
      onInvoiceCreated: input.onExternalDocumentCreated
        ? async ({ invoiceId, minimaxOrgId }) => {
            await input.onExternalDocumentCreated?.({
              externalDocumentId: String(invoiceId),
              minimaxOrgId: minimaxOrgId || null,
              documentNumber: payload.invoiceNumber,
              mode: "live",
            })
          }
        : undefined,
    })

    const plan = buildMinimaxOrderCallPlan(
      {
        ...payload,
        eorCode:
          result.eor ??
          (input.paymentMethod === "card" ? "MINIMAX_LIVE_EOR" : null),
      },
      { paymentMethod: input.paymentMethod }
    )
    const externalDocumentId =
      result.invoiceId != null ? String(result.invoiceId) : result.invoiceNumber
    if (result.pdfBase64) {
      this.pdfStore.set(externalDocumentId, base64ToBytes(result.pdfBase64))
    }

    return {
      providerId: this.providerId,
      mode: "live",
      externalDocumentId,
      documentNumber: result.invoiceNumber,
      zoi: result.zoi,
      eor: result.eor,
      pdfBase64: result.pdfBase64,
      issuedAt: payload.issuedAt,
      routing: { tier: plan.tier, customerCode: plan.customerCode },
    }
  }

  async issueCreditNote(
    input: CanonicalCreditNoteRequest
  ): Promise<ErpIssuedDocument> {
    const sandbox = input.isTestMode === true || this.sandboxMode
    const issuedAtDate = new Date()
    const currentYear = issuedAtDate.getFullYear()
    const extId = Number(input.originalExternalDocumentId)
    const validExtId = Number.isSafeInteger(extId) && extId > 0
    const deferred = !sandbox && !validExtId

    if (deferred) {
      this.log(
        "warn",
        "ERP credit note deferred to deterministic non-fiscalized ref (original ERP invoice id missing or invalid — accountant sign-off pending)",
        {
          providerId: this.providerId,
          orderId: input.originalExternalRef,
          originalInvoiceNumber: input.originalInvoiceNumber ?? null,
        }
      )
    }

    if (sandbox || deferred) {
      const creditNoteNumber = sandboxReference(
        "DOP",
        input.externalRef,
        currentYear
      )
      this.log(
        "info",
        "ERP dry-run: deterministic non-fiscalized credit note reference (no provider call)",
        {
          providerId: this.providerId,
          mode: "sandbox_noop",
          creditNoteNumber,
          originalInvoiceNumber: input.originalInvoiceNumber ?? null,
        }
      )

      return {
        providerId: this.providerId,
        mode: "sandbox_noop",
        externalDocumentId: creditNoteNumber,
        documentNumber: creditNoteNumber,
        zoi: null,
        eor: null,
        pdfBase64: null,
        issuedAt: issuedAtDate.toISOString(),
      }
    }

    const result = await this.client.copyToCreditNote({
      originalInvoiceId: extId,
      paymentMethod: input.paymentMethod,
      isTestMode: false,
      refundAmountEur:
        input.amountCents > 0
          ? Number((input.amountCents / 100).toFixed(2))
          : null,
      originalTotalEur:
        typeof input.originalTotalCents === "number" &&
        input.originalTotalCents > 0
          ? Number((input.originalTotalCents / 100).toFixed(2))
          : null,
      isFullRefund: input.isFullRefund,
      reason: input.reason ?? null,
    })
    const creditNoteNumber =
      result.creditNoteNumber ??
      sandboxReference("DOP", input.externalRef, currentYear)
    const externalDocumentId =
      result.creditNoteInvoiceId != null
        ? String(result.creditNoteInvoiceId)
        : creditNoteNumber
    if (result.pdfBase64) {
      this.pdfStore.set(externalDocumentId, base64ToBytes(result.pdfBase64))
    }

    return {
      providerId: this.providerId,
      mode: "live",
      externalDocumentId,
      documentNumber: creditNoteNumber,
      zoi: result.zoi,
      eor: result.eor,
      pdfBase64: result.pdfBase64,
      issuedAt: issuedAtDate.toISOString(),
    }
  }

  async lookupByExternalRef(
    externalRef: string
  ): Promise<ErpIssuedDocument | null> {
    if (this.sandboxMode || !externalRef.trim()) {
      return null
    }
    const found = await this.client.findIssuedInvoiceByExternalRef(externalRef)
    if (!found) {
      return null
    }
    const externalDocumentId = String(found.invoiceId)
    if (found.pdfBase64) {
      this.pdfStore.set(externalDocumentId, base64ToBytes(found.pdfBase64))
    }
    const mode: ErpMode = this.config.draftOnly ? "draft" : "live"

    const issuedAtDate = new Date()

    return {
      providerId: this.providerId,
      mode,
      externalDocumentId,
      documentNumber: found.invoiceNumber,
      zoi: found.zoi,
      eor: found.eor,
      pdfBase64: found.pdfBase64,
      issuedAt: issuedAtDate.toISOString(),
      status: found.status ?? null,
      minimaxOrgId: this.config.orgId || null,
      documentStage: mode === "draft" ? "draft" : "issued",
    }
  }

  async resumeExistingInvoice(input: {
    externalDocumentId: string
    paymentMethod: "card" | "bank_transfer"
    fallbackDocumentNumber?: string | null
  }): Promise<ErpIssuedDocument> {
    if (this.sandboxMode) {
      throw new Error(
        "MinimaxErpAdapter.resumeExistingInvoice is unavailable in sandbox mode"
      )
    }
    const numericId = Number(input.externalDocumentId)
    if (!Number.isSafeInteger(numericId) || numericId <= 0) {
      throw new Error(
        `Invalid existing Minimax invoice ID: '${input.externalDocumentId}'`
      )
    }

    const detail = await this.client.getIssuedInvoice(numericId)
    if (!detail) {
      throw new Error(
        `Existing Minimax invoice ${String(numericId)} could not be fetched`
      )
    }

    const issuedAtDate = new Date()
    if (
      this.config.paymentMode !== "live" ||
      this.config.draftOnly ||
      this.config.minimaxEnv !== "live"
    ) {
      return {
        providerId: this.providerId,
        mode: "draft",
        externalDocumentId: String(detail.invoiceId),
        documentNumber:
          detail.invoiceNumber ||
          input.fallbackDocumentNumber ||
          String(detail.invoiceId),
        status: detail.status ?? null,
        zoi: detail.zoi,
        eor: detail.eor,
        pdfBase64: detail.pdfBase64,
        issuedAt: issuedAtDate.toISOString(),
        minimaxOrgId: this.config.orgId || null,
        documentStage: "draft",
      }
    }

    const needsFiscalize =
      detail.status === "O" ||
      (input.paymentMethod === "card" && !detail.eor?.trim())

    if (needsFiscalize) {
      const issued = await this.client.issueExistingInvoiceAndFiscalize({
        invoiceId: numericId,
        paymentMethod: input.paymentMethod,
        fallbackInvoiceNumber:
          detail.invoiceNumber || input.fallbackDocumentNumber || undefined,
        rowVersion: detail.rowVersion ?? null,
      })
      if (issued.pdfBase64) {
        this.pdfStore.set(String(numericId), base64ToBytes(issued.pdfBase64))
      }

      return {
        providerId: this.providerId,
        mode: "live",
        externalDocumentId: String(numericId),
        documentNumber: issued.invoiceNumber,
        status: "I",
        zoi: issued.zoi,
        eor: issued.eor,
        pdfBase64: issued.pdfBase64,
        issuedAt: issuedAtDate.toISOString(),
        minimaxOrgId: this.config.orgId || null,
        documentStage: "issued",
      }
    }

    if (detail.pdfBase64) {
      this.pdfStore.set(String(numericId), base64ToBytes(detail.pdfBase64))
    }

    return {
      providerId: this.providerId,
      mode: "live",
      externalDocumentId: String(detail.invoiceId),
      documentNumber:
        detail.invoiceNumber ||
        input.fallbackDocumentNumber ||
        String(detail.invoiceId),
      status: detail.status ?? null,
      zoi: detail.zoi,
      eor: detail.eor,
      pdfBase64: detail.pdfBase64,
      issuedAt: issuedAtDate.toISOString(),
      minimaxOrgId: this.config.orgId || null,
      documentStage: "issued",
    }
  }

  async fetchInvoicePdfBase64(
    externalDocumentId: string
  ): Promise<string | null> {
    if (this.sandboxMode) {
      return null
    }
    const numericId = Number(externalDocumentId)
    if (!Number.isSafeInteger(numericId) || numericId <= 0) {
      return null
    }
    const pdfBase64 = await this.client.fetchIssuedInvoicePdfBase64(numericId)
    if (pdfBase64) {
      this.pdfStore.set(externalDocumentId, base64ToBytes(pdfBase64))
    }

    return pdfBase64
  }

  async getInvoicePdf(
    externalDocumentId: string
  ): Promise<null | { pdfBytes: Uint8Array }> {
    const bytes = this.pdfStore.get(externalDocumentId)

    return bytes ? { pdfBytes: bytes } : null
  }

  async healthCheck(): Promise<{ ok: boolean; detail?: string }> {
    if (this.sandboxMode) {
      return {
        ok: true,
        detail:
          "minimax sandbox (noop_sandbox): no live credentials required — deterministic non-fiscalized references only",
      }
    }
    const ping = await this.client.ping()

    return { ok: ping.ok, detail: ping.detail }
  }
}

/** Provider-agnostic factory — returns the current Minimax implementation. */
export function createAccountingErpAdapter(options?: {
  config?: MinimaxLiveConfig
  fetchFn?: typeof fetch
  sql?: AccountingSqlExecutor
  env?: Record<string, string | undefined>
  pdfStore?: Map<string, Uint8Array>
}): AccountingErpAdapter {
  return new MinimaxErpAdapter(options)
}
