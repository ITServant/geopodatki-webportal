import { B2B_SUBSCRIPTION_SKUS } from "./create-checkout-order.js"
import {
  runInPaymentTransaction,
  type PaymentPoolLike,
  type PaymentSqlClient,
} from "./mark-order-paid.js"
import { B2B_QUOTA_TIERS, entitlementTierForSku } from "../quotas/b2b-quotas.js"

export type RedeemVpogledFailure =
  | "not_a_member"
  | "quota_exceeded"
  | "deep_opn_not_included"
  | "insufficient_credits"
  | "no_entitlement"

export interface RedeemVpogledInput {
  /** Actor + personal-scope owner (session.user.id). */
  userId: string
  /** Resolved active `ops.company_member` company (nullable = personal scope). */
  companyId?: string | null
  parcelEid: string
  /** `true` = `bundle_deep_opn` redemption (2 vpogleda on packs). */
  needsDeepOpn: boolean
  periodYm?: string
}

export interface RedeemVpogledResult {
  kind: "unlocked" | "already_unlocked" | "error"
  source?: "subscription" | "credit_pack"
  units?: number
  remainingCredits?: number | null
  tier?: "free" | "pro" | "pro_plus" | "studio" | "credit_pack"
  failure?: RedeemVpogledFailure
  quotaUsed?: number
  quotaLimit?: number
}

interface ParcelUnlockInsert {
  scopeKey: string
  companyId: string | null
  userId: string | null
  actorUserId: string
  parcelEid: string
  tierIncludesDeepOpn: boolean
  source: "subscription" | "credit_pack"
}

async function upsertParcelUnlock(
  tx: PaymentSqlClient,
  input: ParcelUnlockInsert
): Promise<void> {
  await tx.query(
    `INSERT INTO ops.parcel_unlock (
       scope_key, company_id, user_id, actor_user_id, parcel_eid,
       tier_includes_deep_opn, source
     ) VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (scope_key, parcel_eid) DO UPDATE
       SET tier_includes_deep_opn = GREATEST(
             ops.parcel_unlock.tier_includes_deep_opn,
             EXCLUDED.tier_includes_deep_opn
           ),
           source = EXCLUDED.source,
           actor_user_id = EXCLUDED.actor_user_id`,
    [
      input.scopeKey,
      input.companyId,
      input.userId,
      input.actorUserId,
      input.parcelEid,
      input.tierIncludesDeepOpn,
      input.source,
    ]
  )
}

/**
 * Atomic on-parcel `vpogled` redemption (blueprint §3.3, D10/D11).
 *
 * Runs in a single Postgres transaction:
 *  1. Permanent `ops.parcel_unlock` idempotency FIRST — revisiting an
 *     already-unlocked parcel (even in a later month) never deducts again.
 *  2. Subscription path: member-scoped company (fail-closed when not an active
 *     `ops.company_member`), monthly quota locked via `ops.b2b_usage_monthly`,
 *     `deep_opn` blocked on tiers without `deepOpnIncluded` (Pro = never).
 *  3. Credit-pack path: FIFO earliest-expiring pack, atomic `-1` (standard) /
 *     `-2` (`bundle_deep_opn`) debit with per-user actor audit row.
 */
export async function redeemVpogled(
  poolOrClient: PaymentPoolLike,
  input: RedeemVpogledInput
): Promise<RedeemVpogledResult> {
  return runInPaymentTransaction(poolOrClient, (tx) =>
    redeemVpogledInTx(tx, input)
  )
}

export async function redeemVpogledInTx(
  tx: PaymentSqlClient,
  input: RedeemVpogledInput
): Promise<RedeemVpogledResult> {
  const now = new Date()
  const periodYm = input.periodYm ?? now.toISOString().slice(0, 7)
  const { companyId, userId, parcelEid } = input
  const needsDeepOpn = input.needsDeepOpn
  const scopeKey = companyId ? `company:${companyId}` : `user:${userId}`

  await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
    `${scopeKey}:${parcelEid}`,
  ])

  // 1. Permanent per-parcel idempotency.
  const existingRes = await tx.query<{ tier_includes_deep_opn: boolean }>(
    `SELECT tier_includes_deep_opn
     FROM ops.parcel_unlock
     WHERE scope_key = $1 AND parcel_eid = $2
     LIMIT 1`,
    [scopeKey, parcelEid]
  )
  const existingDeep = existingRes.rows[0]?.tier_includes_deep_opn ?? null
  if (existingDeep !== null && (existingDeep || !needsDeepOpn)) {
    return { kind: "already_unlocked" }
  }
  const isDeepOpnUpgrade = existingDeep === false && needsDeepOpn
  // Standard unlock exists and the caller now upgrades to `bundle_deep_opn`
  // (pack delta = -1; subscriptions pay nothing extra on deep-opn tiers).

  // Tenant isolation: B2B scope requires an active membership (fail-closed).
  let quotaExhaustedFallback: RedeemVpogledResult | null = null
  if (companyId) {
    const memberRes = await tx.query<{ id: string }>(
      `SELECT id
       FROM ops.company_member
       WHERE company_id = $1 AND user_id = $2 AND status = 'active'
       LIMIT 1`,
      [companyId, userId]
    )
    if (!memberRes.rows[0]) {
      return { kind: "error", failure: "not_a_member" }
    }

    // 2a. Subscription path.
    const subRes = await tx.query<{
      order_id: string
      company_id: string
      sku: string
    }>(
      `SELECT o.order_id, o.company_id, pv.sku
       FROM ops.order_ext o
       JOIN pricing.price_version pv ON pv.id = o.price_version_id
       WHERE o.company_id = $1
         AND o.payment_state = 'paid'
         AND o.access_revoked_at IS NULL
         AND (o.subscription_status IS NULL OR o.subscription_status IN ('active', 'trialing'))
         AND (o.current_period_end IS NULL OR o.current_period_end > now())
         AND pv.sku = ANY($2)
         AND o.created_at >= now() - interval '366 days'
       ORDER BY o.created_at DESC
       LIMIT 1`,
      [companyId, Array.from(B2B_SUBSCRIPTION_SKUS)]
    )
    const sub = subRes.rows[0]
    if (sub?.sku) {
      const limits = B2B_QUOTA_TIERS[sub.sku as keyof typeof B2B_QUOTA_TIERS]
      const tier = entitlementTierForSku(sub.sku)
      if (needsDeepOpn && !limits.deepOpnIncluded) {
        return {
          kind: "error",
          failure: "deep_opn_not_included",
          tier,
        }
      }

      await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
        `${companyId}:${periodYm}`,
      ])
      const lockRes = await tx.query<{ reports_used: number }>(
        `SELECT reports_used
         FROM ops.b2b_usage_monthly
         WHERE company_id = $1 AND period_ym = $2
         FOR UPDATE`,
        [companyId, periodYm]
      )
      const used = Number(lockRes.rows[0]?.reports_used ?? 0)
      if (!isDeepOpnUpgrade && used >= limits.monthlyReports) {
        // Fall through to ops.credit_pack_balance so stacked add-on credits
        // (pack_5 / pack_10 / credit_pack_*) are consumed seamlessly.
        quotaExhaustedFallback = {
          kind: "error",
          failure: "quota_exceeded",
          quotaUsed: used,
          quotaLimit: limits.monthlyReports,
          tier,
        }
      } else {
        if (!isDeepOpnUpgrade) {
          await tx.query(
            `INSERT INTO ops.b2b_usage_monthly (company_id, period_ym, reports_used)
             VALUES ($1, $2, 1)
             ON CONFLICT (company_id, period_ym) DO UPDATE
               SET reports_used = ops.b2b_usage_monthly.reports_used + 1,
                   updated_at = now()`,
            [companyId, periodYm]
          )
        }
        await upsertParcelUnlock(tx, {
          scopeKey,
          companyId,
          userId: null,
          actorUserId: userId,
          parcelEid,
          tierIncludesDeepOpn: needsDeepOpn,
          source: "subscription",
        })

        return {
          kind: "unlocked",
          source: "subscription",
          units: isDeepOpnUpgrade ? 0 : 1,
          tier,
          quotaUsed: isDeepOpnUpgrade ? used : used + 1,
          quotaLimit: limits.monthlyReports,
        }
      }
    }
  }

  // 2b. Credit-pack path (FIFO earliest-expiring, atomic debit).
  const units = needsDeepOpn ? (isDeepOpnUpgrade ? 1 : 2) : 1
  const packRes = await tx.query<{
    id: string
    credits_remaining: number
  }>(
    `SELECT id, credits_remaining
     FROM ops.credit_pack_balance
     WHERE (company_id = $1 OR (company_id IS NULL AND user_id = $2))
       AND credits_remaining > 0
       AND (expires_at IS NULL OR expires_at > now())
       AND COALESCE(is_test_mode, false) = false
     ORDER BY expires_at ASC NULLS LAST, created_at ASC
     LIMIT 1
     FOR UPDATE`,
    [companyId ?? null, userId]
  )
  const pack = packRes.rows[0]
  if (!pack) {
    if (quotaExhaustedFallback) {
      return quotaExhaustedFallback
    }

    return { kind: "error", failure: "no_entitlement" }
  }
  if (Number(pack.credits_remaining) < units) {
    return { kind: "error", failure: "insufficient_credits" }
  }

  const debitRes = await tx.query<{ credits_remaining: number }>(
    `UPDATE ops.credit_pack_balance
     SET credits_remaining = credits_remaining - $2
     WHERE id = $1
     RETURNING credits_remaining`,
    [pack.id, units]
  )
  const remaining = Number(debitRes.rows[0]?.credits_remaining ?? 0)

  await tx.query(
    `INSERT INTO ops.credit_pack_ledger (
       pack_id, parcel_eid, delta, actor_user_id
     ) VALUES ($1, $2, $3, $4)`,
    [pack.id, parcelEid, -units, userId]
  )
  await upsertParcelUnlock(tx, {
    scopeKey,
    companyId: companyId ?? null,
    userId: companyId ? null : userId,
    actorUserId: userId,
    parcelEid,
    tierIncludesDeepOpn: needsDeepOpn,
    source: "credit_pack",
  })

  return {
    kind: "unlocked",
    source: "credit_pack",
    units,
    remainingCredits: remaining,
    tier: "credit_pack",
  }
}
