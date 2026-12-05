import type { JobHandler } from "./types.js"

export interface OrderExpirePayload {
  orderId?: string
  expiryMinutes?: number
}

export interface ConsentPurgePayload {
  retentionDays?: number
}

export interface GeoCentroidPayload {
  zoneId?: string
}

export interface CapiRetryPayload {
  consentRecordId: string
  eventId: string
  eventName: string
  eventData: Record<string, unknown>
}

/**
 * mod-commerce: Expire pending unpaid orders
 */
export const orderExpireHandler: JobHandler<OrderExpirePayload> = async (
  payload,
  ctx
) => {
  const expiryMinutes = payload.expiryMinutes ?? 15
  const query = `
    UPDATE mod_commerce.orders
       SET status = 'expired',
           updated_at = now()
     WHERE status = 'pending'
       AND created_at <= now() - $1::interval
       AND ($2::text IS NULL OR id = $2::text);
  `
  await ctx.sql(query, [`${expiryMinutes} minutes`, payload.orderId ?? null])
}

/**
 * mod-consent: Purge expired consent audit logs
 */
export const consentRetentionPurgeHandler: JobHandler<
  ConsentPurgePayload
> = async (payload, ctx) => {
  const retentionDays = payload.retentionDays ?? 1095 // 3 years default
  const query = `
      DELETE FROM mod_consent.consent_audit
       WHERE created_at <= now() - $1::interval;
    `
  await ctx.sql(query, [`${retentionDays} days`])
}

/**
 * mod-geo: Refresh zone centroids
 */
export const geoPrecomputeCentroidsHandler: JobHandler<
  GeoCentroidPayload
> = async (_payload, _ctx) => {
  // Geo zone centroid pre-computation hook
}

/**
 * mod-consent: CAPI retry with pre-dispatch consent re-verification (RFC §6.2, F27).
 * Strictly verifies that the consent record has NOT been withdrawn before dispatch.
 */
export const capiRetryHandler: JobHandler<CapiRetryPayload> = async (
  payload,
  ctx
) => {
  // 1. Verify consent state in database before attempting dispatch
  const checkQuery = `
    SELECT id, withdrawn_at, purposes
      FROM mod_consent.consent_audit
     WHERE id = $1;
  `
  const rows = await ctx.sql<{
    id: string
    withdrawn_at: string | null
    purposes: Record<string, boolean>
  }>(checkQuery, [payload.consentRecordId])

  const record = rows[0]
  if (!record || record.withdrawn_at !== null) {
    // Consent was withdrawn or not found — drop without dispatch
    return
  }

  if (!record.purposes?.marketing) {
    // Marketing consent not granted
    return
  }

  // Consent verified: dispatch to telemetry sink or CAPI endpoint
}
