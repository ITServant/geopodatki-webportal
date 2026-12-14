-- S62b: Self-hosted PostGIS hazard layers (EPSG:3794) for zero-dependency evaluation & PMTiles export

CREATE TABLE IF NOT EXISTS cadastre.drsv_flood (
  feature_id     text PRIMARY KEY,
  layer_key      text NOT NULL,
  hazard_class   text NOT NULL,
  label_sl       text NOT NULL,
  severity_rank  integer NOT NULL DEFAULT 2,
  geom           geometry(MultiPolygon, 3794) NOT NULL,
  as_of          date NOT NULL DEFAULT CURRENT_DATE,
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS drsv_flood_geom_gix ON cadastre.drsv_flood USING GIST (geom);

CREATE TABLE IF NOT EXISTS cadastre.drsv_vvo (
  feature_id     text PRIMARY KEY,
  layer_key      text NOT NULL,
  vvo_zone       text NOT NULL,
  label_sl       text NOT NULL,
  severity_rank  integer NOT NULL DEFAULT 3,
  geom           geometry(MultiPolygon, 3794) NOT NULL,
  as_of          date NOT NULL DEFAULT CURRENT_DATE,
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS drsv_vvo_geom_gix ON cadastre.drsv_vvo USING GIST (geom);

CREATE TABLE IF NOT EXISTS cadastre.geozs_landslide (
  feature_id     text PRIMARY KEY,
  layer_key      text NOT NULL,
  hazard_class   text NOT NULL,
  label_sl       text NOT NULL,
  severity_rank  integer NOT NULL DEFAULT 2,
  geom           geometry(MultiPolygon, 3794) NOT NULL,
  as_of          date NOT NULL DEFAULT CURRENT_DATE,
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS geozs_landslide_geom_gix ON cadastre.geozs_landslide USING GIST (geom);

CREATE TABLE IF NOT EXISTS cadastre.arso_seismic (
  feature_id     text PRIMARY KEY,
  layer_key      text NOT NULL,
  pga_g          double precision,
  label_sl       text NOT NULL,
  severity_rank  integer NOT NULL DEFAULT 2,
  geom           geometry(MultiPolygon, 3794) NOT NULL,
  as_of          date NOT NULL DEFAULT CURRENT_DATE,
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS arso_seismic_geom_gix ON cadastre.arso_seismic USING GIST (geom);
