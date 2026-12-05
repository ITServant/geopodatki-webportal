import {
  boolean,
  jsonb,
  pgSchema,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core"

export const controlPlaneSchema = pgSchema("control_plane")

export const cpTenants = controlPlaneSchema.table("tenants", {
  brandId: text("brand_id").primaryKey(),
  displayName: text("display_name").notNull(),
  segment: text("segment").notNull(),
  tier: text("tier").notNull().default("foundation"),
  umamiWebsiteId: text("umami_website_id"),
  telemetryTokenHash: text("telemetry_token_hash").notNull(),
  previousTelemetryTokenHash: text("previous_telemetry_token_hash"),
  tokenRotatedAt: timestamp("token_rotated_at", { withTimezone: true }),
  status: text("status").notNull().default("active"),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
})

export const cpHeartbeats = controlPlaneSchema.table("heartbeats", {
  id: uuid("id").defaultRandom().primaryKey(),
  brandId: text("brand_id")
    .notNull()
    .references(() => cpTenants.brandId),
  receivedAt: timestamp("received_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  buildSha: text("build_sha").notNull(),
  entitlementMode: text("entitlement_mode").notNull(),
  manifestDigest: text("manifest_digest"),
  signatureValid: boolean("signature_valid").notNull(),
  cryptoExpired: boolean("crypto_expired").notNull(),
  reviewOverdue: boolean("review_overdue").notNull(),
  mountedModules: jsonb("mounted_modules").$type<string[]>().notNull(),
  effectiveUiModules: jsonb("effective_ui_modules").$type<string[]>().notNull(),
  unrecognizedModules: jsonb("unrecognized_modules")
    .$type<string[]>()
    .notNull(),
  metricsJson: jsonb("metrics_json").$type<Record<string, number>>().notNull(),
  healthJson: jsonb("health_json").$type<Record<string, unknown>>().notNull(),
})

export const cpAdvisoryAlerts = controlPlaneSchema.table("advisory_alerts", {
  id: uuid("id").defaultRandom().primaryKey(),
  brandId: text("brand_id")
    .notNull()
    .references(() => cpTenants.brandId),
  ruleCode: text("rule_code").notNull(),
  severity: text("severity").notNull(),
  title: text("title").notNull(),
  rationale: text("rationale").notNull(),
  recommendedModule: text("recommended_module"),
  status: text("status").notNull().default("open"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
})
