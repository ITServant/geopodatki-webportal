import {
  boolean,
  integer,
  jsonb,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core"

import { coreSchema } from "../dual-plane.js"

/**
 * BetterAuth Unified Identity Plane tables in `core` schema.
 */
export const user = coreSchema.table("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  role: text("role").notNull().default("crew"),
  banned: boolean("banned").notNull().default(false),
  banReason: text("ban_reason"),
  banExpires: timestamp("ban_expires", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
})

export const session = coreSchema.table("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
})

export const account = coreSchema.table("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at", {
    withTimezone: true,
  }),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at", {
    withTimezone: true,
  }),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
})

export const verification = coreSchema.table("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
})

/**
 * Outbox-mirrored master records from Strapi `public` plane.
 * Store `strapi_document_id` as plain text — ZERO cross-schema FKs to `public.*`.
 */
export const clients = coreSchema.table("clients", {
  id: uuid("id").defaultRandom().primaryKey(),
  brandId: text("brand_id").notNull().default("default"),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  taxId: text("tax_id"),
  vatId: text("vat_id"),
  reverseCharge: boolean("reverse_charge").notNull().default(false),
  strapiDocumentId: text("strapi_document_id"),
  strapiVersion: integer("strapi_version").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
})

export const projects = coreSchema.table("projects", {
  id: uuid("id").defaultRandom().primaryKey(),
  brandId: text("brand_id").notNull().default("default"),
  code: text("code").notNull().unique(),
  clientId: uuid("client_id").references(() => clients.id, {
    onDelete: "restrict",
  }),
  name: text("name").notNull(),
  status: text("status").notNull().default("ACTIVE"),
  strapiDocumentId: text("strapi_document_id"),
  strapiVersion: integer("strapi_version").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
})

export const assetsMaster = coreSchema.table("assets_master", {
  id: uuid("id").defaultRandom().primaryKey(),
  brandId: text("brand_id").notNull().default("default"),
  sku: text("sku").notNull().unique(),
  name: text("name").notNull(),
  category: text("category").notNull(),
  strapiDocumentId: text("strapi_document_id"),
  strapiVersion: integer("strapi_version").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
})

export const driverCredentials = coreSchema.table("driver_credentials", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  licenseCategories: jsonb("license_categories")
    .$type<string[]>()
    .notNull()
    .default([]),
  licenseExpiresAt: timestamp("license_expires_at", {
    withTimezone: true,
  }).notNull(),
  medicalExpiresAt: timestamp("medical_expires_at", { withTimezone: true }),
  precisionCertExpiresAt: timestamp("precision_cert_expires_at", {
    withTimezone: true,
  }),
  strapiDocumentId: text("strapi_document_id"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
})

export const memberships = coreSchema.table(
  "memberships",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    brandId: text("brand_id").notNull(),
    role: text("role").notNull().default("crew"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [unique("memberships_user_brand_uniq").on(t.userId, t.brandId)]
)

export const slugHistory = coreSchema.table(
  "slug_history",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    brandId: text("brand_id").notNull(),
    locale: text("locale").notNull(),
    oldSlug: text("old_slug").notNull(),
    newSlug: text("new_slug").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique("slug_history_brand_locale_old_uniq").on(
      t.brandId,
      t.locale,
      t.oldSlug
    ),
  ]
)

export const intakeFiles = coreSchema.table("intake_files", {
  id: uuid("id").defaultRandom().primaryKey(),
  brandId: text("brand_id").notNull(),
  quarantineBucket: text("quarantine_bucket").notNull().default("app-intake"),
  objectKey: text("object_key").notNull(),
  sha256: text("sha256").notNull(),
  mimeType: text("mime_type").notNull(),
  byteSize: integer("byte_size").notNull(),
  scanStatus: text("scan_status").notNull().default("QUARANTINED"),
  promotedBucket: text("promoted_bucket"),
  promotedKey: text("promoted_key"),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
})

export const brandEntitlements = coreSchema.table("brand_entitlements", {
  brandId: text("brand_id").primaryKey(),
  entitlementMode: text("entitlement_mode")
    .notNull()
    .default("legacy_unmanaged"),
  unprovisionedSince: timestamp("unprovisioned_since", { withTimezone: true })
    .notNull()
    .defaultNow(),
  tier: text("tier").notNull().default("foundation"),
  manifestJson: jsonb("manifest_json").$type<Record<string, unknown>>(),
  manifestDigest: text("manifest_digest"),
  kid: text("kid"),
  validUntil: timestamp("valid_until", { withTimezone: true }),
  reviewDueAt: timestamp("review_due_at", { withTimezone: true }),
  issuedAt: timestamp("issued_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
})

export const brandEntitlementHistory = coreSchema.table(
  "brand_entitlement_history",
  {
    historyId: uuid("history_id").defaultRandom().primaryKey(),
    brandId: text("brand_id").notNull(),
    entitlementMode: text("entitlement_mode").notNull(),
    tier: text("tier").notNull(),
    manifestJson: jsonb("manifest_json").$type<Record<string, unknown>>(),
    manifestDigest: text("manifest_digest"),
    kid: text("kid"),
    validUntil: timestamp("valid_until", { withTimezone: true }),
    reviewDueAt: timestamp("review_due_at", { withTimezone: true }),
    issuedAt: timestamp("issued_at", { withTimezone: true }),
    recordedAt: timestamp("recorded_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    supersededAt: timestamp("superseded_at", { withTimezone: true }),
  }
)

export const domainEvents = coreSchema.table("domain_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  brandId: text("brand_id").notNull(),
  schemaVersion: integer("schema_version").notNull().default(1),
  eventType: text("event_type").notNull(),
  aggregateType: text("aggregate_type").notNull(),
  aggregateId: text("aggregate_id").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  occurredAt: timestamp("occurred_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  dispatchedAt: timestamp("dispatched_at", { withTimezone: true }),
  deadLetteredAt: timestamp("dead_lettered_at", { withTimezone: true }),
  attempts: integer("attempts").notNull().default(0),
  lastError: text("last_error"),
})
