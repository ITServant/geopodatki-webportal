/**
 * Canonical feature entitlements seed & server-side gate helpers.
 * Mirrors `ops.feature_entitlement(feature_key, tier, enabled, limit_int, metadata)`
 * from `packages/mod-ops/drizzle/0021_feature_entitlement.sql`.
 *
 * IMPORTANT: Gates and limits ONLY — zero monetary amounts.
 * All prices live exclusively in `pricing.price_version`.
 */

export type FeatureEntitlementTier =
  | "free"
  | "one_off"
  | "pro"
  | "pro_plus"
  | "studio"
  | "institutional"

export type FeatureKey =
  | "summary_web"
  | "j3a_blockers_preview"
  | "j2_ev_emv_register"
  | "pdf_v4_audited"
  | "dxf_gpkg_export"
  | "deep_opn_articles"
  | "seats"
  | "api_req_per_month"
  | "branding_co_brand"
  | "branding_white_label"
  | "j4_zkgji_overlay"
  | "j5_watchlist_alerts"
  | "j5_static_key_export"
  | "billing_channels"

export interface FeatureEntitlementRow {
  readonly featureKey: FeatureKey
  readonly tier: FeatureEntitlementTier
  readonly enabled: boolean
  readonly limitInt: number | null
  readonly metadata: Readonly<Record<string, unknown>>
}

const ALL_TIERS: readonly FeatureEntitlementTier[] = [
  "free",
  "one_off",
  "pro",
  "pro_plus",
  "studio",
  "institutional",
]

function row(
  featureKey: FeatureKey,
  tier: FeatureEntitlementTier,
  enabled: boolean,
  limitInt: number | null = null,
  metadata: Readonly<Record<string, unknown>> = {}
): FeatureEntitlementRow {
  return { featureKey, tier, enabled, limitInt, metadata }
}

/**
 * Canonical in-memory seed matching `0021_feature_entitlement.sql`.
 * Gates and limits only — zero prices.
 */
export const FEATURE_ENTITLEMENT_SEED: readonly FeatureEntitlementRow[] = [
  // summary_web
  ...ALL_TIERS.map((tier) => row("summary_web", tier, true)),

  // j3a_blockers_preview (KN 155/156/124 facts; upcoming J-Alpha-3)
  row("j3a_blockers_preview", "free", true, null, {
    mode: "badge",
    release: "j_alpha_3",
  }),
  row("j3a_blockers_preview", "one_off", true, null, {
    mode: "full",
    release: "j_alpha_3",
  }),
  row("j3a_blockers_preview", "pro", true, null, {
    mode: "full",
    release: "j_alpha_3",
  }),
  row("j3a_blockers_preview", "pro_plus", true, null, {
    mode: "full",
    release: "j_alpha_3",
  }),
  row("j3a_blockers_preview", "studio", true, null, {
    mode: "full",
    release: "j_alpha_3",
  }),
  row("j3a_blockers_preview", "institutional", true, null, {
    mode: "full",
    release: "j_alpha_3",
  }),

  // j2_ev_emv_register (EV 361 + EMV 128, ref 2025-01-01; upcoming J-Alpha-3)
  row("j2_ev_emv_register", "free", false, null, { release: "j_alpha_3" }),
  row("j2_ev_emv_register", "one_off", true, null, {
    mode: "full",
    release: "j_alpha_3",
  }),
  row("j2_ev_emv_register", "pro", true, null, {
    mode: "full",
    release: "j_alpha_3",
  }),
  row("j2_ev_emv_register", "pro_plus", true, null, {
    mode: "full",
    release: "j_alpha_3",
  }),
  row("j2_ev_emv_register", "studio", true, null, {
    mode: "full",
    release: "j_alpha_3",
  }),
  row("j2_ev_emv_register", "institutional", true, null, {
    mode: "full",
    release: "j_alpha_3",
  }),

  // pdf_v4_audited (payload SHA-256)
  row("pdf_v4_audited", "free", false, 0),
  row("pdf_v4_audited", "one_off", true, 1, { scope: "per_order" }),
  row("pdf_v4_audited", "pro", true, 7, { period: "monthly", rollover: false }),
  row("pdf_v4_audited", "pro_plus", true, 25, {
    period: "monthly",
    rollover: false,
  }),
  row("pdf_v4_audited", "studio", true, 70, {
    period: "monthly",
    rollover: false,
  }),
  row("pdf_v4_audited", "institutional", true, 500, {
    period: "monthly",
    rollover: false,
    org_cap: true,
  }),

  // dxf_gpkg_export
  row("dxf_gpkg_export", "free", false, 0),
  row("dxf_gpkg_export", "one_off", true, null, { scope: "bundle_only" }),
  row("dxf_gpkg_export", "pro", true, 60, {
    period: "monthly",
    daily_cap: 60,
  }),
  row("dxf_gpkg_export", "pro_plus", true, 200, {
    period: "monthly",
    daily_cap: 200,
  }),
  row("dxf_gpkg_export", "studio", true, 500, {
    period: "monthly",
    daily_cap: 500,
  }),
  row("dxf_gpkg_export", "institutional", true, null, { org_cap: true }),

  // deep_opn_articles
  row("deep_opn_articles", "free", false),
  row("deep_opn_articles", "one_off", true, null, { scope: "bundle_deep_opn" }),
  row("deep_opn_articles", "pro", false),
  row("deep_opn_articles", "pro_plus", true),
  row("deep_opn_articles", "studio", true),
  row("deep_opn_articles", "institutional", true),

  // seats
  row("seats", "free", true, 1),
  row("seats", "one_off", true, 1),
  row("seats", "pro", true, 1),
  row("seats", "pro_plus", true, 3),
  row("seats", "studio", true, 5),
  row("seats", "institutional", true, 10, { org_cap: true }),

  // api_req_per_month
  row("api_req_per_month", "free", false, 0),
  row("api_req_per_month", "one_off", false, 0),
  row("api_req_per_month", "pro", true, 1000),
  row("api_req_per_month", "pro_plus", true, 5000),
  row("api_req_per_month", "studio", true, 20_000),
  row("api_req_per_month", "institutional", true, 50_000, { org_cap: true }),

  // branding_co_brand
  row("branding_co_brand", "free", false),
  row("branding_co_brand", "one_off", false),
  row("branding_co_brand", "pro", false),
  row("branding_co_brand", "pro_plus", true),
  row("branding_co_brand", "studio", true),
  row("branding_co_brand", "institutional", true),

  // branding_white_label
  row("branding_white_label", "free", false),
  row("branding_white_label", "one_off", false),
  row("branding_white_label", "pro", false),
  row("branding_white_label", "pro_plus", false),
  row("branding_white_label", "studio", true),
  row("branding_white_label", "institutional", false),

  // j4_zkgji_overlay (J-Beta, schematic only)
  row("j4_zkgji_overlay", "free", false, null, {
    release: "j_beta",
    schematic_only: true,
  }),
  row("j4_zkgji_overlay", "one_off", false, null, {
    release: "j_beta",
    schematic_only: true,
  }),
  row("j4_zkgji_overlay", "pro", true, null, {
    release: "j_beta",
    schematic_only: true,
  }),
  row("j4_zkgji_overlay", "pro_plus", true, null, {
    release: "j_beta",
    schematic_only: true,
  }),
  row("j4_zkgji_overlay", "studio", true, null, {
    release: "j_beta",
    schematic_only: true,
  }),
  row("j4_zkgji_overlay", "institutional", true, null, {
    release: "j_beta",
    schematic_only: true,
  }),

  // j5_watchlist_alerts (J-Beta)
  row("j5_watchlist_alerts", "free", false, 0, { release: "j_beta" }),
  row("j5_watchlist_alerts", "one_off", false, 0, { release: "j_beta" }),
  row("j5_watchlist_alerts", "pro", true, 10, { release: "j_beta" }),
  row("j5_watchlist_alerts", "pro_plus", true, 50, { release: "j_beta" }),
  row("j5_watchlist_alerts", "studio", true, 250, { release: "j_beta" }),
  row("j5_watchlist_alerts", "institutional", true, 1000, {
    release: "j_beta",
  }),

  // j5_static_key_export (J-Beta JSON/CSV)
  row("j5_static_key_export", "free", false, null, { release: "j_beta" }),
  row("j5_static_key_export", "one_off", false, null, { release: "j_beta" }),
  row("j5_static_key_export", "pro", false, null, { release: "j_beta" }),
  row("j5_static_key_export", "pro_plus", true, null, {
    release: "j_beta",
    formats: ["json", "csv"],
  }),
  row("j5_static_key_export", "studio", true, null, {
    release: "j_beta",
    formats: ["json", "csv"],
  }),
  row("j5_static_key_export", "institutional", true, null, {
    release: "j_beta",
    formats: ["json", "csv"],
  }),

  // billing_channels
  row("billing_channels", "free", false, null, { channels: [] }),
  row("billing_channels", "one_off", true, null, { channels: ["stripe"] }),
  row("billing_channels", "pro", true, null, { channels: ["stripe", "sepa"] }),
  row("billing_channels", "pro_plus", true, null, {
    channels: ["stripe", "sepa"],
  }),
  row("billing_channels", "studio", true, null, {
    channels: ["stripe", "sepa"],
  }),
  row("billing_channels", "institutional", true, null, {
    channels: ["invoice", "ujp_eracun", "narocilnica"],
    billing_cycle: "annual",
  }),
] as const

const SEED_INDEX = new Map<string, FeatureEntitlementRow>(
  FEATURE_ENTITLEMENT_SEED.map((r) => [`${r.featureKey}:${r.tier}`, r])
)

/**
 * Resolves the canonical entitlement row for `(featureKey, tier)`.
 * Optional `overrides` lets callers overlay live rows fetched from
 * `ops.feature_entitlement` (or per-org institutional caps).
 */
export function resolveFeatureEntitlement(
  featureKey: FeatureKey,
  tier: FeatureEntitlementTier,
  overrides?: readonly FeatureEntitlementRow[]
): FeatureEntitlementRow {
  const override = overrides?.find(
    (r) => r.featureKey === featureKey && r.tier === tier
  )
  if (override) return override

  return (
    SEED_INDEX.get(`${featureKey}:${tier}`) ?? {
      featureKey,
      tier,
      enabled: false,
      limitInt: 0,
      metadata: {},
    }
  )
}

export function isFeatureEnabled(
  featureKey: FeatureKey,
  tier: FeatureEntitlementTier,
  overrides?: readonly FeatureEntitlementRow[]
): boolean {
  return resolveFeatureEntitlement(featureKey, tier, overrides).enabled
}

export function getFeatureLimit(
  featureKey: FeatureKey,
  tier: FeatureEntitlementTier,
  overrides?: readonly FeatureEntitlementRow[]
): number {
  const entry = resolveFeatureEntitlement(featureKey, tier, overrides)

  return entry.enabled ? (entry.limitInt ?? 0) : 0
}

/**
 * Maps a SKU string to its canonical `FeatureEntitlementTier`.
 */
export function resolveTierFromSku(
  sku: string | null | undefined
): FeatureEntitlementTier {
  if (!sku) return "free"
  if (sku === "institutional" || sku.startsWith("institutional_")) {
    return "institutional"
  }
  if (sku.startsWith("b2b_studio") || sku === "topup_studio_single") {
    return "studio"
  }
  if (sku.startsWith("b2b_pro_plus") || sku === "topup_pro_plus_single") {
    return "pro_plus"
  }
  if (sku.startsWith("b2b_pro") || sku === "topup_pro_single") {
    return "pro"
  }
  if (sku === "summary_free") return "free"

  return "one_off"
}
