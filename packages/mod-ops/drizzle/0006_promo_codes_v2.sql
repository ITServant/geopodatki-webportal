-- Promo codes v2: full DB-backed promo_code table, ops.order_ext linkage, and seeded test codes

CREATE TABLE IF NOT EXISTS ops.promo_code (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code           text NOT NULL UNIQUE,
  discount_type  text NOT NULL DEFAULT 'free_100' CHECK (discount_type IN ('percent', 'fixed_eur', 'free_100')),
  discount_value numeric(10, 2) NOT NULL DEFAULT 100.00,
  allowed_skus   text[],
  max_uses       integer,
  used_count     integer NOT NULL DEFAULT 0,
  max_unlocks    integer NOT NULL DEFAULT 3,
  expires_at     timestamptz,
  is_active      boolean NOT NULL DEFAULT true,
  created_by     text NOT NULL DEFAULT 'system',
  note           text,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- Upgrade existing 0003 ops.promo_code schema if it was already created with legacy columns
DO $$
DECLARE
  v_pkey_name text;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'ops' AND table_name = 'promo_code' AND column_name = 'active'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'ops' AND table_name = 'promo_code' AND column_name = 'is_active'
  ) THEN
    ALTER TABLE ops.promo_code RENAME COLUMN active TO is_active;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'ops' AND table_name = 'promo_code' AND column_name = 'id'
  ) THEN
    ALTER TABLE ops.promo_code ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid();

    SELECT conname INTO v_pkey_name
    FROM pg_constraint
    WHERE conrelid = 'ops.promo_code'::regclass AND contype = 'p'
    LIMIT 1;

    IF v_pkey_name IS NOT NULL THEN
      EXECUTE format('ALTER TABLE ops.promo_code DROP CONSTRAINT %I', v_pkey_name);
    END IF;

    ALTER TABLE ops.promo_code ADD PRIMARY KEY (id);
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = 'ops.promo_code'::regclass
        AND contype = 'u'
        AND conname = 'promo_code_code_key'
    ) THEN
      ALTER TABLE ops.promo_code ADD CONSTRAINT promo_code_code_key UNIQUE (code);
    END IF;
  END IF;
END $$;

ALTER TABLE ops.promo_code
  ADD COLUMN IF NOT EXISTS discount_type text NOT NULL DEFAULT 'free_100',
  ADD COLUMN IF NOT EXISTS discount_value numeric(10, 2) NOT NULL DEFAULT 100.00,
  ADD COLUMN IF NOT EXISTS allowed_skus text[],
  ADD COLUMN IF NOT EXISTS max_unlocks integer NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS created_by text NOT NULL DEFAULT 'system',
  ADD COLUMN IF NOT EXISTS note text;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'ops' AND table_name = 'promo_code' AND column_name = 'discount_pct'
  ) THEN
    UPDATE ops.promo_code
    SET discount_type = CASE WHEN discount_pct >= 100 THEN 'free_100' ELSE 'percent' END,
        discount_value = discount_pct::numeric(10, 2)
    WHERE discount_value = 100.00 AND discount_pct <> 100;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'ops.promo_code'::regclass
      AND conname = 'chk_promo_code_discount_type'
  ) THEN
    ALTER TABLE ops.promo_code
      ADD CONSTRAINT chk_promo_code_discount_type
      CHECK (discount_type IN ('percent', 'fixed_eur', 'free_100'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS ops_promo_code_upper_code_idx
  ON ops.promo_code (upper(code));

-- Seed the 3 existing hardcoded test promo codes
INSERT INTO ops.promo_code (
  code, discount_type, discount_value, allowed_skus, max_uses, is_active, created_by, note
)
VALUES
  ('PRIJATELJ100', 'free_100', 100.00, NULL, NULL, true, 'system', 'Testna beta koda za prijatelje (100 % popust)'),
  ('GEODET-TEST',  'free_100', 100.00, NULL, NULL, true, 'system', 'Interna testna koda za geodete (100 % popust)'),
  ('ANZE-DEMO',    'free_100', 100.00, NULL, NULL, true, 'system', 'Demo koda za predstavitve (100 % popust)')
ON CONFLICT (code) DO NOTHING;

-- Link promo codes to ops.order_ext and allow payment_method = 'promo_100'
ALTER TABLE ops.order_ext
  ADD COLUMN IF NOT EXISTS promo_code_id uuid REFERENCES ops.promo_code(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS promo_code text;

DO $$
DECLARE
  v_chk record;
BEGIN
  FOR v_chk IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'ops.order_ext'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%payment_method%'
  LOOP
    EXECUTE format('ALTER TABLE ops.order_ext DROP CONSTRAINT %I', v_chk.conname);
  END LOOP;

  ALTER TABLE ops.order_ext
    ADD CONSTRAINT chk_order_ext_payment_method
    CHECK (payment_method IN ('card', 'bank_transfer', 'promo_100'));
END $$;
