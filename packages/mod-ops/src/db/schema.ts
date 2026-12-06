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
    .$type<"card" | "bank_transfer">()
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
