-- STAR-132: Subscription plan change scheduling (Option B FURS-compliant downgrades)
-- and Stripe subscription id tracking for webhook stale-event ordering.

ALTER TABLE ops.subscription
  ADD COLUMN IF NOT EXISTS pending_sku text,
  ADD COLUMN IF NOT EXISTS scheduled_change_at timestamptz;

ALTER TABLE ops.stripe_webhook_event
  ADD COLUMN IF NOT EXISTS stripe_subscription_id text;

CREATE INDEX IF NOT EXISTS idx_ops_stripe_webhook_event_sub_created
  ON ops.stripe_webhook_event (stripe_subscription_id, stripe_created_at DESC)
  WHERE stripe_subscription_id IS NOT NULL;
