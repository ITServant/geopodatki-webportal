-- Sprint S66: Stripe session ID & idempotent confirmation email timestamp on ops.order_ext

ALTER TABLE ops.order_ext
  ADD COLUMN IF NOT EXISTS stripe_session_id text,
  ADD COLUMN IF NOT EXISTS email_sent_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_order_ext_stripe_session_id
  ON ops.order_ext (stripe_session_id)
  WHERE stripe_session_id IS NOT NULL;
