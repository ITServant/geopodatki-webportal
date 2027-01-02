-- 0025: 2-way multi-address email cockpit, delivery webhook tracking, and contact threads
-- Additive and idempotent. Safe to run multiple times.

BEGIN;

-- 1. Extend ops.email_delivery_log for Resend-grade delivery telemetry
ALTER TABLE ops.email_delivery_log
  ADD COLUMN IF NOT EXISTS from_email text,
  ADD COLUMN IF NOT EXISTS subject text,
  ADD COLUMN IF NOT EXISTS delivery_status text NOT NULL DEFAULT 'sent',
  ADD COLUMN IF NOT EXISTS delivered_at timestamptz,
  ADD COLUMN IF NOT EXISTS bounced_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_event_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_email_delivery_log_provider_msg_id
  ON ops.email_delivery_log (provider_message_id)
  WHERE provider_message_id IS NOT NULL;

-- 2. Extend ops.contact_message for multi-mailbox routing and conversation state
ALTER TABLE ops.contact_message
  ADD COLUMN IF NOT EXISTS received_on text NOT NULL DEFAULT 'podpora@geopodatki.si',
  ADD COLUMN IF NOT EXISTS external_message_id text,
  ADD COLUMN IF NOT EXISTS last_message_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS unread_count integer NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_contact_message_received_on
  ON ops.contact_message (received_on, last_message_at DESC);

CREATE INDEX IF NOT EXISTS idx_contact_message_external_msg_id
  ON ops.contact_message (external_message_id)
  WHERE external_message_id IS NOT NULL;

-- Expand contact_message_category_check to include 'direct_email' alongside all 8 existing categories
DO $$
DECLARE
  v_conname text;
BEGIN
  SELECT c.conname INTO v_conname
  FROM pg_constraint c
  JOIN pg_class t ON t.oid = c.conrelid
  JOIN pg_namespace n ON n.oid = t.relnamespace
  WHERE n.nspname = 'ops'
    AND t.relname = 'contact_message'
    AND c.contype = 'c'
    AND pg_get_constraintdef(c.oid) LIKE '%category%';

  IF v_conname IS NOT NULL THEN
    EXECUTE format('ALTER TABLE ops.contact_message DROP CONSTRAINT %I', v_conname);
  END IF;

  ALTER TABLE ops.contact_message
    ADD CONSTRAINT contact_message_category_check
    CHECK (category IN (
      'splosno',
      'narocilo',
      'b2b_ponudba',
      'podatki_opn',
      'pravno_gdpr',
      'tehnicno',
      'predlog',
      'custom_offer',
      'direct_email'
    ));
END
$$;

-- 3. Create ops.contact_thread for chronological 2-way conversation threads
CREATE TABLE IF NOT EXISTS ops.contact_thread (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id uuid NOT NULL REFERENCES ops.contact_message(id) ON DELETE CASCADE,
  direction text NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  from_email text NOT NULL,
  to_email text NOT NULL,
  subject text NOT NULL,
  body_text text NOT NULL,
  body_html text,
  rfc_message_id text,
  in_reply_to text,
  provider_message_id text,
  actor text,
  attachments jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_contact_thread_contact_created
  ON ops.contact_thread (contact_id, created_at ASC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_contact_thread_rfc_message_id
  ON ops.contact_thread (rfc_message_id)
  WHERE rfc_message_id IS NOT NULL;

-- Backfill last_message_at and unread_count for pre-0025 rows (idempotent per contact)
UPDATE ops.contact_message
SET last_message_at = COALESCE(replied_at, created_at)
WHERE last_message_at IS DISTINCT FROM COALESCE(replied_at, created_at)
  AND NOT EXISTS (
    SELECT 1 FROM ops.contact_thread ct WHERE ct.contact_id = ops.contact_message.id
  );

UPDATE ops.contact_message
SET unread_count = CASE WHEN status = 'new' THEN 1 ELSE 0 END
WHERE unread_count = 0
  AND status = 'new'
  AND NOT EXISTS (
    SELECT 1 FROM ops.contact_thread ct WHERE ct.contact_id = ops.contact_message.id
  );

-- Runtime role grants
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ops.email_delivery_log TO geopodatki_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ops.contact_message TO geopodatki_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ops.contact_thread TO geopodatki_app;

COMMIT;
