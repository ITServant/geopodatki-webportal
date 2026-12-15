-- S67: Self-hosted GURS RN address search & building-parcel links (`geopodatki_geo`)

CREATE TABLE IF NOT EXISTS cadastre.building_parcels (
  stavba_eid    text NOT NULL,
  ko_id         integer NOT NULL,
  st_stavbe     text,
  parcel_eid    text,
  parcel_number text NOT NULL,
  overlap_m2    double precision,
  is_primary    boolean NOT NULL DEFAULT false,
  PRIMARY KEY (stavba_eid, ko_id, parcel_number)
);

CREATE INDEX IF NOT EXISTS building_parcels_ko_st_idx
  ON cadastre.building_parcels (ko_id, st_stavbe);

CREATE INDEX IF NOT EXISTS building_parcels_eid_primary_idx
  ON cadastre.building_parcels (stavba_eid, is_primary DESC, overlap_m2 DESC NULLS LAST);

ALTER TABLE cadastre.address_search
  ADD COLUMN IF NOT EXISTS stavba_eid text,
  ADD COLUMN IF NOT EXISTS st_stavbe text;

ALTER TABLE cadastre.address_search
  ALTER COLUMN parcel_eid DROP NOT NULL,
  ALTER COLUMN ko_id DROP NOT NULL,
  ALTER COLUMN parcel_number DROP NOT NULL;

CREATE INDEX IF NOT EXISTS address_search_trgm_idx
  ON cadastre.address_search USING gin (search_normalized gin_trgm_ops);

CREATE INDEX IF NOT EXISTS address_search_street_norm_idx
  ON cadastre.address_search (lower(street), postal_code, settlement);
