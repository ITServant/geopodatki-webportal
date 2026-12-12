-- S43 Fiscal Artifacts, Credit Notes, Test Isolation & Fiscal Retry Queue (ADR-0012, ADR-0013)
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS accounting.issued_invoice (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL,
  invoice_number text NOT NULL UNIQUE,
  invoice_series text,
  zoi text,
  eor text,
  minimax_invoice_id bigint,
  pdf_object_key text,
  credit_note_of uuid REFERENCES accounting.issued_invoice(id),
  is_test_mode boolean NOT NULL DEFAULT false,
  issued_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE accounting.issued_invoice
  ADD COLUMN IF NOT EXISTS invoice_series text,
  ADD COLUMN IF NOT EXISTS zoi text,
  ADD COLUMN IF NOT EXISTS eor text,
  ADD COLUMN IF NOT EXISTS minimax_invoice_id bigint,
  ADD COLUMN IF NOT EXISTS pdf_object_key text,
  ADD COLUMN IF NOT EXISTS credit_note_of uuid REFERENCES accounting.issued_invoice(id),
  ADD COLUMN IF NOT EXISTS is_test_mode boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS accounting_issued_invoice_order_idx
  ON accounting.issued_invoice (order_id);

ALTER TABLE accounting.invoice_sequence
  ADD COLUMN IF NOT EXISTS is_test_mode boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS accounting.fiscal_retry_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'succeeded', 'failed')),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS accounting_fiscal_retry_queue_poll_idx
  ON accounting.fiscal_retry_queue (status, next_attempt_at)
  WHERE status IN ('pending', 'failed');
