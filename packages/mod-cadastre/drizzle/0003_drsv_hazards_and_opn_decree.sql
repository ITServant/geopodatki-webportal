-- S31 geospatial cache for verified geohub.gov.si DRSV/MK layers & municipal Deep OPN (EPSG:3794)
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Parcel-scoped DRSV / ZON / MK Spatial Hazard & Regime Cache
CREATE TABLE IF NOT EXISTS cadastre.drsv_hazards_cache (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parcel_eid text NOT NULL,
  service_layer_key text NOT NULL,
  hazard_domain text NOT NULL
    CHECK (hazard_domain IN ('flood', 'erosion', 'landslide', 'avalanche', 'water_protection', 'water_land', 'nature', 'heritage', 'agglomeration')),
  severity_rank smallint NOT NULL DEFAULT 0 CHECK (severity_rank BETWEEN 0 AND 4),
  source_object_id text,
  label_sl text NOT NULL,
  intersect_area_m2 numeric(12, 2),
  intersect_share_pct numeric(5, 2),
  nearest_distance_m numeric(8, 2),
  attributes_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  geom geometry(Geometry, 3794),
  fetched_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days')
);

CREATE INDEX IF NOT EXISTS drsv_hazards_cache_parcel_idx
  ON cadastre.drsv_hazards_cache (parcel_eid, service_layer_key);
CREATE INDEX IF NOT EXISTS drsv_hazards_cache_expires_idx
  ON cadastre.drsv_hazards_cache (expires_at);
CREATE INDEX IF NOT EXISTS drsv_hazards_cache_geom_gix
  ON cadastre.drsv_hazards_cache USING GIST (geom);

-- 2. Municipal OPN Enote urejanja prostora (EUP) Polygons (12 mestne občine + širitev)
CREATE TABLE IF NOT EXISTS cadastre.opn_eup_zones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  municipality_code text NOT NULL,
  municipality_name text NOT NULL,
  is_city_municipality boolean NOT NULL DEFAULT false,
  eup_code text NOT NULL,
  eup_name text,
  nrp_code text NOT NULL,
  nrp_detail text,
  pip_reference text,
  opn_act_ref text NOT NULL,
  uradni_list_ref text,
  source_url text,
  effective_from date,
  geom geometry(MultiPolygon, 3794) NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (municipality_code, eup_code, nrp_code)
);

CREATE INDEX IF NOT EXISTS opn_eup_zones_geom_gix
  ON cadastre.opn_eup_zones USING GIST (geom);
CREATE INDEX IF NOT EXISTS opn_eup_zones_muni_eup_idx
  ON cadastre.opn_eup_zones (municipality_code, eup_code);

-- 3. Structured Municipal OPN Decree Articles (Deep OPN — verbatim citati in parametri)
CREATE TABLE IF NOT EXISTS cadastre.opn_decree_articles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  municipality_code text NOT NULL,
  eup_code text,
  nrp_code text,
  article_no text NOT NULL,
  paragraph_no text,
  topic text NOT NULL
    CHECK (topic IN ('namembnost', 'fz_fi', 'visina_etaznost', 'odmiki', 'oblikovanje', 'zelene_povrsine', 'parkiranje', 'komunalna_oprema', 'varstvo', 'splosno')),
  title_sl text NOT NULL,
  verbatim_text text NOT NULL,
  parameters_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  citation_locator text NOT NULL,
  uradni_list_ref text NOT NULL,
  source_url text,
  confidence text NOT NULL DEFAULT 'verbatim'
    CHECK (confidence IN ('verbatim', 'derived', 'curated', 'unverified')),
  valid_from date,
  valid_to date,
  reviewed_by text,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS opn_decree_articles_uniq_idx
  ON cadastre.opn_decree_articles (
    municipality_code,
    COALESCE(eup_code, '*'),
    COALESCE(nrp_code, '*'),
    article_no,
    COALESCE(paragraph_no, '*')
  );
CREATE INDEX IF NOT EXISTS opn_decree_articles_lookup_idx
  ON cadastre.opn_decree_articles (municipality_code, eup_code, nrp_code);
CREATE INDEX IF NOT EXISTS opn_decree_articles_text_trgm_idx
  ON cadastre.opn_decree_articles USING GIN (verbatim_text gin_trgm_ops);
