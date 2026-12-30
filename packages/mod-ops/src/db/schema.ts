import {
  bigserial,
  boolean,
  char,
  integer,
  jsonb,
  numeric,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core"

export const ops = pgSchema("ops")
export const pricing = pgSchema("pricing")

export const opsCommand = ops.table("command", {
  id: uuid("id").defaultRandom().primaryKey(),
  commandName: text("command_name").notNull(),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  actorId: text("actor_id").notNull(),
  actorRole: text("actor_role").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  status: text("status")
    .$type<
      "pending" | "awaiting_approval" | "executed" | "failed" | "rejected"
    >()
    .notNull(),
  result: jsonb("result").$type<Record<string, unknown>>(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  executedAt: timestamp("executed_at", { withTimezone: true }),
})

export const opsCommandEvent = ops.table("command_event", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  commandId: uuid("command_id")
    .notNull()
    .references(() => opsCommand.id),
  eventType: text("event_type").notNull(),
  actorId: text("actor_id").notNull(),
  detail: jsonb("detail").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
})

export const opsCommandApproval = ops.table("command_approval", {
  id: uuid("id").defaultRandom().primaryKey(),
  commandId: uuid("command_id")
    .notNull()
    .references(() => opsCommand.id),
  approverId: text("approver_id").notNull(),
  selfApproved: boolean("self_approved").notNull().default(false),
  decision: text("decision").$type<"approved" | "rejected">().notNull(),
  reason: text("reason"),
  decidedAt: timestamp("decided_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
})

export const opsOrderExt = ops.table("order_ext", {
  orderId: uuid("order_id").primaryKey(),
  userId: text("user_id"),
  parcelEid: text("parcel_eid"),
  taxRegime: text("tax_regime").$type<"non_vat" | "vat">().notNull(),
  paymentMethod: text("payment_method")
    .$type<"card" | "bank_transfer" | "promo_100">()
    .notNull(),
  paymentState: text("payment_state")
    .$type<
      "pending" | "awaiting_bank_transfer" | "paid" | "failed" | "refunded"
    >()
    .notNull(),
  priceVersionId: uuid("price_version_id")
    .notNull()
    .references(() => pricingPriceVersion.id),
  acquisition: jsonb("acquisition")
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),
  companyId: uuid("company_id").references(() => opsCompany.id),
  parentOrderId: uuid("parent_order_id"),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  proformaStatus: text("proforma_status").$type<
    "not_applicable" | "awaiting_payment" | "reminded" | "paid" | "expired"
  >(),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  reminderSentAt: timestamp("reminder_sent_at", { withTimezone: true }),
  stripePaymentIntentId: text("stripe_payment_intent_id"),
  billingCompanyId: uuid("billing_company_id").references(() => opsCompany.id),
  billingSnapshotJson: jsonb("billing_snapshot_json").$type<
    Record<string, unknown>
  >(),
  promoCodeId: uuid("promo_code_id"),
  promoCode: text("promo_code"),
  isTestMode: boolean("is_test_mode").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
})

export const opsB2bUsageMonthly = ops.table(
  "b2b_usage_monthly",
  {
    companyId: uuid("company_id")
      .notNull()
      .references(() => opsCompany.id, { onDelete: "cascade" }),
    periodYm: text("period_ym").notNull(),
    reportsUsed: integer("reports_used").notNull().default(0),
    dxfOverAgeCount: integer("dxf_overage_count").notNull().default(0),
    dxfOverAgeUnitEur: numeric("dxf_overage_unit_eur", {
      precision: 6,
      scale: 2,
    })
      .notNull()
      .default("0.60"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [primaryKey({ columns: [t.companyId, t.periodYm] })]
)

export const opsB2bDxfUsageDaily = ops.table(
  "b2b_dxf_usage_daily",
  {
    companyId: uuid("company_id")
      .notNull()
      .references(() => opsCompany.id, { onDelete: "cascade" }),
    dayYmd: text("day_ymd").notNull(),
    dxfUsed: integer("dxf_used").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [primaryKey({ columns: [t.companyId, t.dayYmd] })]
)

export const opsPolicy = ops.table("policy", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
})

export const opsCompany = ops.table("company", {
  id: uuid("id").defaultRandom().primaryKey(),
  legalName: text("legal_name").notNull(),
  normalizedName: text("normalized_name").notNull(),
  taxNumber: text("tax_number"),
  isVatPayer: boolean("is_vat_payer"),
  registrationNumber: text("registration_number"),
  legalForm: text("legal_form"),
  address: text("address"),
  postalCode: text("postal_code"),
  city: text("city"),
  countryCode: char("country_code", { length: 2 }).notNull().default("SI"),
  status: text("status")
    .$type<"pending" | "verified" | "rejected" | "stale">()
    .notNull()
    .default("pending"),
  source: text("source")
    .$type<"manual" | "prs_public" | "customer_self" | "import">()
    .notNull(),
  verifiedBy: text("verified_by"),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  contactId: text("contact_id"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
})

export const opsOffer = ops.table("offer", {
  id: uuid("id").defaultRandom().primaryKey(),
  token: text("token").notNull().unique(),
  companyId: uuid("company_id").references(() => opsCompany.id),
  status: text("status")
    .$type<"draft" | "sent" | "accepted" | "expired" | "cancelled">()
    .notNull(),
  validUntil: timestamp("valid_until", { withTimezone: true }).notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
})

export const opsOfferLine = ops.table("offer_line", {
  id: uuid("id").defaultRandom().primaryKey(),
  offerId: uuid("offer_id")
    .notNull()
    .references(() => opsOffer.id, { onDelete: "cascade" }),
  priceVersionId: uuid("price_version_id")
    .notNull()
    .references(() => pricingPriceVersion.id),
  quantity: integer("quantity").notNull(),
  customNote: text("custom_note"),
})

export const pricingProduct = pricing.table("product", {
  sku: text("sku").primaryKey(),
  segment: text("segment")
    .$type<"consumer" | "business" | "credits">()
    .notNull(),
  nameSl: text("name_sl").notNull(),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
})

export const pricingPriceVersion = pricing.table("price_version", {
  id: uuid("id").defaultRandom().primaryKey(),
  sku: text("sku")
    .notNull()
    .references(() => pricingProduct.sku),
  amount: numeric("amount", { precision: 10, scale: 2 }).notNull(),
  currency: char("currency", { length: 3 }).notNull().default("EUR"),
  taxRegime: text("tax_regime").$type<"non_vat" | "vat">().notNull(),
  vatRate: numeric("vat_rate", { precision: 5, scale: 2 }),
  billingPeriod: text("billing_period").$type<
    "one_off" | "monthly" | "annual"
  >(),
  effectiveFrom: timestamp("effective_from", { withTimezone: true })
    .defaultNow()
    .notNull(),
  publishedBy: text("published_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
})

export const pricingPromo = pricing.table("promo", {
  id: uuid("id").defaultRandom().primaryKey(),
  code: text("code").notNull().unique(),
  discountType: text("discount_type")
    .$type<"percent" | "fixed_eur">()
    .notNull(),
  discountValue: numeric("discount_value", {
    precision: 10,
    scale: 2,
  }).notNull(),
  maxRedemptions: integer("max_redemptions"),
  validFrom: timestamp("valid_from", { withTimezone: true })
    .defaultNow()
    .notNull(),
  validTo: timestamp("valid_to", { withTimezone: true }),
  active: boolean("active").notNull().default(true),
})

export const pricingPromoRedemption = pricing.table("promo_redemption", {
  id: uuid("id").defaultRandom().primaryKey(),
  promoId: uuid("promo_id")
    .notNull()
    .references(() => pricingPromo.id),
  orderId: uuid("order_id").notNull(),
  redeemedAt: timestamp("redeemed_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
})

export const opsRevenueYtd = ops
  .view("revenue_ytd", {
    calendarYear: timestamp("calendar_year", { withTimezone: true }),
    ytdEur: numeric("ytd_eur", { precision: 12, scale: 2 }),
    paidOrders: integer("paid_orders"),
  })
  .existing()

export const opsContactMessage = ops.table("contact_message", {
  id: uuid("id").defaultRandom().primaryKey(),
  category: text("category")
    .$type<
      | "splosno"
      | "narocilo"
      | "b2b_ponudba"
      | "podatki_opn"
      | "pravno_gdpr"
      | "tehnicno"
    >()
    .notNull()
    .default("splosno"),
  status: text("status")
    .$type<"new" | "in_progress" | "resolved" | "archived">()
    .notNull()
    .default("new"),
  fullName: text("full_name").notNull(),
  email: text("email").notNull(),
  phone: text("phone"),
  companyName: text("company_name"),
  subject: text("subject").notNull(),
  message: text("message").notNull(),
  koId: integer("ko_id"),
  parcelNumber: text("parcel_number"),
  sourcePath: text("source_path"),
  userId: text("user_id"),
  crmContactId: uuid("crm_contact_id"),
  ipHash: text("ip_hash"),
  assignedTo: text("assigned_to"),
  internalNotes: text("internal_notes"),
  repliedAt: timestamp("replied_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
})

export const opsSavedParcel = ops.table("saved_parcel", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: text("user_id").notNull(),
  companyId: uuid("company_id").references(() => opsCompany.id, {
    onDelete: "set null",
  }),
  parcelEid: text("parcel_eid").notNull(),
  koId: integer("ko_id").notNull(),
  koName: text("ko_name"),
  parcelNumber: text("parcel_number").notNull(),
  municipality: text("municipality"),
  areaM2: numeric("area_m2", { precision: 12, scale: 2 }),
  label: text("label"),
  notes: text("notes"),
  mergedGroupId: text("merged_group_id"),
  watchAlerts: boolean("watch_alerts").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
})

export const opsPartnerBrand = ops.table("partner_brand", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: text("user_id").notNull().unique(),
  companyId: uuid("company_id").references(() => opsCompany.id, {
    onDelete: "set null",
  }),
  mode: text("mode")
    .$type<"co_brand" | "white_label">()
    .notNull()
    .default("co_brand"),
  displayName: text("display_name").notNull(),
  subtitle: text("subtitle"),
  footerContact: text("footer_contact"),
  accentHex: char("accent_hex", { length: 7 }).notNull().default("#B4532A"),
  logoS3Key: text("logo_s3_key"),
  logoMime: text("logo_mime").$type<
    "image/png" | "image/jpeg" | "image/webp" | null
  >(),
  logoBytes: integer("logo_bytes"),
  logoWidthPx: integer("logo_width_px"),
  logoHeightPx: integer("logo_height_px"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
})

export const opsAccountingOutbox = ops.table("accounting_outbox", {
  id: uuid("id").defaultRandom().primaryKey(),
  orderId: uuid("order_id")
    .notNull()
    .references(() => opsOrderExt.orderId, { onDelete: "restrict" }),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  invoiceNumber: text("invoice_number"),
  paymentMethod: text("payment_method")
    .$type<"card" | "bank_transfer" | "promo_100">()
    .notNull(),
  taxRegime: text("tax_regime")
    .$type<"non_vat" | "vat">()
    .notNull()
    .default("non_vat"),
  amountEur: numeric("amount_eur", { precision: 10, scale: 2 }).notNull(),
  syncTier: text("sync_tier")
    .$type<"tier_a_direct" | "tier_b_aggregate_posting">()
    .notNull()
    .default("tier_a_direct"),
  eorCode: text("eor_code"),
  zoisCode: text("zois_code"),
  revolutTxId: text("revolut_tx_id"),
  status: text("status")
    .$type<
      | "pending"
      | "processing"
      | "draft_created"
      | "synced"
      | "awaiting_eor"
      | "failed"
      | "dead_letter"
    >()
    .notNull()
    .default("pending"),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  lastError: text("last_error"),
  lastHttpStatus: integer("last_http_status"),
  lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
  externalRef: text("external_ref"),
  externalRequestStartedAt: timestamp("external_request_started_at", {
    withTimezone: true,
  }),
  minimaxExternalId: text("minimax_external_id"),
  minimaxOrgId: text("minimax_org_id"),
  documentStage: text("document_stage"),
  payload: jsonb("payload")
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),
  isTestMode: boolean("is_test_mode").notNull().default(false),
  syncedAt: timestamp("synced_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
})

export const opsStripeWebhookEvent = ops.table("stripe_webhook_event", {
  eventId: text("event_id").primaryKey(),
  eventType: text("event_type").notNull(),
  stripeSubscriptionId: text("stripe_subscription_id"),
  orderId: uuid("order_id").references(() => opsOrderExt.orderId, {
    onDelete: "set null",
  }),
  receivedAt: timestamp("received_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
})

export const opsB2bUsageParcelLog = ops.table(
  "b2b_usage_parcel_log",
  {
    companyId: uuid("company_id")
      .notNull()
      .references(() => opsCompany.id, { onDelete: "cascade" }),
    periodYm: char("period_ym", { length: 7 }).notNull(),
    parcelEid: text("parcel_eid").notNull(),
    userId: text("user_id"),
    firstUnlockedAt: timestamp("first_unlocked_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [primaryKey({ columns: [t.companyId, t.periodYm, t.parcelEid] })]
)

export const opsPromoCode = ops.table("promo_code", {
  id: uuid("id").defaultRandom().primaryKey(),
  code: text("code").notNull().unique(),
  discountType: text("discount_type")
    .$type<"percent" | "fixed_eur" | "free_100">()
    .notNull()
    .default("free_100"),
  discountValue: numeric("discount_value", {
    precision: 10,
    scale: 2,
  })
    .notNull()
    .default("100.00"),
  allowedSkus: text("allowed_skus").array(),
  maxUses: integer("max_uses"),
  usedCount: integer("used_count").notNull().default(0),
  maxUnlocks: integer("max_unlocks").notNull().default(3),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  isActive: boolean("is_active").notNull().default(true),
  createdBy: text("created_by").notNull().default("system"),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
})

export const opsApiKey = ops.table("api_key", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: text("user_id").notNull(),
  name: text("name").notNull(),
  keyPrefix: text("key_prefix").notNull(),
  keyHash: text("key_hash").notNull().unique(),
  requestCount: integer("request_count").notNull().default(0),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
})

export const opsCreditPackBalance = ops.table("credit_pack_balance", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: text("user_id").notNull(),
  companyId: uuid("company_id").references(() => opsCompany.id),
  priceVersionId: uuid("price_version_id")
    .notNull()
    .references(() => pricingPriceVersion.id),
  sku: text("sku").notNull(),
  creditsTotal: integer("credits_total").notNull(),
  creditsRemaining: integer("credits_remaining").notNull(),
  orderId: uuid("order_id")
    .unique()
    .references(() => opsOrderExt.orderId),
  isTestMode: boolean("is_test_mode").notNull().default(false),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
})

export const opsCreditPackLedger = ops.table("credit_pack_ledger", {
  id: uuid("id").defaultRandom().primaryKey(),
  packId: uuid("pack_id")
    .notNull()
    .references(() => opsCreditPackBalance.id, { onDelete: "cascade" }),
  parcelEid: text("parcel_eid").notNull(),
  delta: integer("delta").notNull(),
  reversedAt: timestamp("reversed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
})

export const opsFursRegistry = ops.table("furs_registry", {
  taxId: text("tax_id").primaryKey(),
  registrationNo: text("registration_no"),
  name: text("name").notNull(),
  nameNormalized: text("name_normalized").notNull(),
  address: text("address"),
  postalCode: text("postal_code"),
  city: text("city"),
  legalForm: text("legal_form"),
  isVatPayer: boolean("is_vat_payer").notNull().default(false),
  syncedAt: timestamp("synced_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
})

export const opsUserCompany = ops.table("user_company", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: text("user_id").notNull(),
  companyId: uuid("company_id")
    .notNull()
    .references(() => opsCompany.id, { onDelete: "cascade" }),
  isDefault: boolean("is_default").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
})

export const opsSubscription = ops.table("subscription", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: text("user_id").notNull(),
  companyId: uuid("company_id").references(() => opsCompany.id, {
    onDelete: "set null",
  }),
  billingCompanyId: uuid("billing_company_id").references(() => opsCompany.id, {
    onDelete: "set null",
  }),
  stripeSubscriptionId: text("stripe_subscription_id").unique(),
  sku: text("sku").notNull(),
  pendingSku: text("pending_sku"),
  scheduledChangeAt: timestamp("scheduled_change_at", { withTimezone: true }),
  status: text("status")
    .$type<"active" | "past_due" | "canceled" | "incomplete" | "trialing">()
    .notNull()
    .default("active"),
  currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
  cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
  isTestMode: boolean("is_test_mode").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
})
