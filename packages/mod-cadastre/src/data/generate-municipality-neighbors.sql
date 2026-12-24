-- One-time PostGIS script to regenerate packages/mod-cadastre/src/data/municipality-neighbors.json
-- Run against the geo database ($DATABASE_URL_GEO):
--   psql "$DATABASE_URL_GEO" -Atc "$(cat packages/mod-cadastre/src/data/generate-municipality-neighbors.sql)" > packages/mod-cadastre/src/data/municipality-neighbors.json
--
-- Computes the 6 nearest neighboring municipalities by centroid distance
-- using cadastre.opn_eup_zones (falls back to cadastre.parcels if needed).

WITH muni_centroids AS (
  SELECT
    lpad(municipality_code::text, 3, '0') AS sifra,
    ST_Centroid(ST_Collect(geom)) AS centroid
  FROM cadastre.opn_eup_zones
  WHERE geom IS NOT NULL
    AND municipality_code IS NOT NULL
  GROUP BY lpad(municipality_code::text, 3, '0')
),
nearest AS (
  SELECT
    a.sifra,
    array_agg(b.sifra ORDER BY ST_Distance(a.centroid, b.centroid)) AS neighbor_sifras
  FROM muni_centroids a
  CROSS JOIN LATERAL (
    SELECT b2.sifra, b2.centroid
    FROM muni_centroids b2
    WHERE b2.sifra <> a.sifra
    ORDER BY a.centroid <-> b2.centroid
    LIMIT 6
  ) b
  GROUP BY a.sifra
)
SELECT jsonb_pretty(jsonb_object_agg(sifra, to_jsonb(neighbor_sifras)))
FROM nearest;
