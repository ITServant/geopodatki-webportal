-- Sprint A (Track A3): Single source of truth for Deep OPN parcel eligibility

CREATE SCHEMA IF NOT EXISTS opn;

CREATE TABLE IF NOT EXISTS opn.parcel_eligibility (
  parcel_eid        text NOT NULL,
  dataset_version   text NOT NULL,
  status            text NOT NULL CHECK (status IN ('eligible', 'ineligible')),
  reason_codes      text[] NOT NULL DEFAULT '{}',
  primary_eup_code  text,
  eup_codes         text[] NOT NULL DEFAULT '{}',
  coverage_share    numeric(5, 4),
  verbatim_articles integer NOT NULL DEFAULT 0,
  computed_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (parcel_eid, dataset_version)
);

CREATE INDEX IF NOT EXISTS idx_opn_parcel_eligibility_dataset_status
  ON opn.parcel_eligibility (dataset_version, status);
