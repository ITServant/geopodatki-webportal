-- Sprint S56: Permanent Parcel Bundle IDs & Resend Email Suppressions (geopodatki_app)

CREATE SCHEMA IF NOT EXISTS ops;

CREATE TABLE IF NOT EXISTS ops.parcel_bundle (
  bundle_id         text PRIMARY KEY,
  ko_id             integer NOT NULL,
  parcel_numbers    text[] NOT NULL,
  bundle_hash       text NOT NULL,
  union_diagonal_m  double precision,
  created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS parcel_bundle_ko_hash_idx
  ON ops.parcel_bundle (ko_id, bundle_hash);

CREATE TABLE IF NOT EXISTS ops.email_suppressions (
  email       text PRIMARY KEY,
  reason      text NOT NULL,
  source      text NOT NULL DEFAULT 'resend',
  job_id      text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
