-- Additive performance index and enrichment cache for sub-50ms /povzetek & PDF lookups
CREATE INDEX IF NOT EXISTS parcels_ko_st_idx
  ON cadastre.parcels (ko_id, parcel_number);

CREATE TABLE IF NOT EXISTS cadastre.parcel_enrichment_cache (
  parcel_eid text PRIMARY KEY,
  payload    jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
