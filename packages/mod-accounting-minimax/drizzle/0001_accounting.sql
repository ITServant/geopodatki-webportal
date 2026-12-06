-- Accounting Schema (`geopodatki_app`)
CREATE SCHEMA IF NOT EXISTS accounting;

CREATE TABLE IF NOT EXISTS accounting.invoice_sequence (
  series_key  text PRIMARY KEY,
  fiscal_year integer NOT NULL,
  next_number integer NOT NULL DEFAULT 1 CHECK (next_number >= 1),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

INSERT INTO accounting.invoice_sequence (series_key, fiscal_year, next_number)
VALUES ('GP', 2026, 1)
ON CONFLICT (series_key) DO NOTHING;
