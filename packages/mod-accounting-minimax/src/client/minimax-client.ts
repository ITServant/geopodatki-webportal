import type { NonVatInvoicePayload } from "../invoice/non-vat-renderer.js"

export interface MinimaxSyncResult {
  mode: "sandbox_noop" | "live"
  invoiceNumber: string
  synced: boolean
}

export class MinimaxClient {
  private readonly enabled: boolean

  constructor(options?: { enabled?: boolean }) {
    this.enabled = options?.enabled ?? false
  }

  async issueInvoice(
    payload: NonVatInvoicePayload
  ): Promise<MinimaxSyncResult> {
    if (!this.enabled) {
      return {
        mode: "sandbox_noop",
        invoiceNumber: payload.invoiceNumber,
        synced: false,
      }
    }

    return {
      mode: "live",
      invoiceNumber: payload.invoiceNumber,
      synced: true,
    }
  }
}
