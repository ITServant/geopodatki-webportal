-- Migration 0019: Prevent duplicate active subscriptions per user or company
-- within the same payment mode (test vs live).
CREATE UNIQUE INDEX IF NOT EXISTS uq_ops_subscription_active_user
  ON ops.subscription (user_id, is_test_mode)
  WHERE user_id IS NOT NULL
    AND company_id IS NULL
    AND status IN ('active', 'trialing', 'past_due');

CREATE UNIQUE INDEX IF NOT EXISTS uq_ops_subscription_active_company
  ON ops.subscription (company_id, is_test_mode)
  WHERE company_id IS NOT NULL
    AND status IN ('active', 'trialing', 'past_due');
