# Runbook: GURS ETN Bulk Ingest (`cadastre.etn_sales`)

Zero-DDL, idempotent procedure for importing official GURS ETN KNP sales data into `geopodatki-geo-db`.

## 1. Download Official Dataset (CC BY 4.0)

- **GURS IPI / JGP:** <https://ipi.eprostor.gov.si/jgp/> (_Evidenca trga nepremičnin — množični izvoz_)
- **Open Data Portal:** <https://podatki.gov.si/> (search: `GURS ETN KNP`)
- Save as `/tmp/gurs-etn-knp.zip` (or CSV), or configure `GURS_ETN_ZIP_URL`.

## 2. Pre-Ingest Backup

```bash
docker exec geopodatki-geo-db pg_dump -U postgres -d geopodatki_geo \
  -Fc -t cadastre.etn_sales -t cadastre.dataset_snapshot \
  > /tmp/etn_pre_ingest_$(date +%F).dump
ls -lh /tmp/etn_pre_ingest_*.dump
```

## 3. Dry-Run & Live Ingest

```bash
# Validate GURS headers, Slovenian decimal commas, dates, and outlier filtering:
node scripts/ingest-gurs-etn.mjs --dry-run --file /tmp/gurs-etn-knp.zip

# Live idempotent upsert (1,000 rows/batch; updates dataset_snapshot + optional cron_state):
DATABASE_URL_GEO="postgresql://etn_ingest_rw:<PASS>@192.168.200.238:5433/geopodatki_geo" \
  node scripts/ingest-gurs-etn.mjs --file /tmp/gurs-etn-knp.zip --as-of $(date +%F)
```

For multiple CSV/ZIP files, replace `--file ...` with `--dir /path/to/etn_dir`.

## 4. Post-Ingest Verification SQL

```bash
docker exec -i geopodatki-geo-db psql -U postgres -d geopodatki_geo <<'SQL'
SELECT dataset_key, row_count, as_of, updated_at
FROM cadastre.dataset_snapshot WHERE dataset_key = 'etn_sales';

SELECT count(*) AS total_rows,
       count(*) FILTER (WHERE price_eur_m2 IS NOT NULL AND price_eur_m2 > 0) AS priced_rows
FROM cadastre.etn_sales;

SELECT count(*) AS municipalities_with_5_plus FROM (
  SELECT lower(trim(statistical_district))
  FROM cadastre.etn_sales
  WHERE price_eur_m2 IS NOT NULL AND price_eur_m2 > 0 AND statistical_district IS NOT NULL
  GROUP BY 1 HAVING count(*) >= 5
) t;

SELECT lower(trim(statistical_district)) AS obcina, count(*) AS n,
       percentile_cont(0.5) WITHIN GROUP (ORDER BY price_eur_m2)::numeric(10,0) AS median_eur_m2
FROM cadastre.etn_sales
WHERE lower(trim(statistical_district)) IN ('ljubljana','mestna občina ljubljana','krško','mestna občina krško')
  AND price_eur_m2 IS NOT NULL AND price_eur_m2 > 0
GROUP BY 1 ORDER BY 1;
SQL
```

Confirm `priced_rows >= 500` (unlocks `/obcine/[slug]` ETN medians across all 212 municipalities).

## 5. Rollback

```bash
docker exec -i geopodatki-geo-db pg_restore -U postgres -d geopodatki_geo \
  --clean --if-exists --no-owner -t etn_sales -t dataset_snapshot \
  < /tmp/etn_pre_ingest_YYYY-MM-DD.dump
```
