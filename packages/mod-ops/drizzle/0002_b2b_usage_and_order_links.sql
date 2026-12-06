-- Sprint S7: B2B quota usage tables + order_ext user/parcel links & FKs

CREATE TABLE IF NOT EXISTS ops.b2b_usage_monthly (
  company_id uuid NOT NULL REFERENCES ops.company(id) ON DELETE CASCADE,
  period_ym text NOT NULL,
  reports_used integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, period_ym)
);

CREATE TABLE IF NOT EXISTS ops.b2b_dxf_usage_daily (
  company_id uuid NOT NULL REFERENCES ops.company(id) ON DELETE CASCADE,
  day_ymd text NOT NULL,
  dxf_used integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, day_ymd)
);

ALTER TABLE ops.order_ext
  ADD COLUMN IF NOT EXISTS user_id text,
  ADD COLUMN IF NOT EXISTS parcel_eid text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'order_ext_price_version_fk'
  ) THEN
    ALTER TABLE ops.order_ext
      ADD CONSTRAINT order_ext_price_version_fk
      FOREIGN KEY (price_version_id) REFERENCES pricing.price_version(id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'order_ext_company_fk'
  ) THEN
    ALTER TABLE ops.order_ext
      ADD CONSTRAINT order_ext_company_fk
      FOREIGN KEY (company_id) REFERENCES ops.company(id);
  END IF;
END $$;
