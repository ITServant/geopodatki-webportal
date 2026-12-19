-- Sprint B (B3) — Unified Terracotta Emails: attachment attestation (`geopodatki_app`)
-- Idempotent. Adds attachment metadata to `ops.email_delivery_log` so the unified
-- mailer records exactly which artifacts (Proforma/Invoice PDF, EPC QR PNG) were
-- attached to each deduplicated delivery (blueprint §4.1, §1.1 `email_sent_at` ownership).
ALTER TABLE ops.email_delivery_log
  ADD COLUMN IF NOT EXISTS attachments jsonb NOT NULL DEFAULT '[]'::jsonb;

-- Textual dedupe scope so operators can audit which lifecycle event a key covers
-- (e.g. `email.order_paid:<orderId>`, `sepa-proforma:<orderId>`).
ALTER TABLE ops.email_delivery_log
  ADD COLUMN IF NOT EXISTS dedupe_scope text;