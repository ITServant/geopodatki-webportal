# Upstream WFS/WMS/ArcGIS Schema Probe Status

- **Probe Timestamp:** 2026-12-05T15:32–15:38+01:00
- **Summary:** All upstream endpoints were temporarily blocked or unavailable at probe time. No XSD, Capabilities XML, or ArcGIS JSON schemas were saved; re-run the probes before writing Drizzle schemas for `geopodatki_geo`.

## 1. GURS KN WFS 2.0.0 (`https://ipi.eprostor.gov.si/wfs-si-gurs-kn/wfs`)

Returned `HTTP/1.1 407 Proxy Authentication Required` (`Server: Apache`, TLS `163.159.10.119:443`, cert `*.eprostor.gov.si` / Ministrstvo za digitalno preobrazbo):

- `SI.GURS.KN:NEP_PARCELE`
- `SI.GURS.KN:NEP_STAVBE`
- `SI.GURS.KN:NEP_DELI_STAVB`
- `SI.GURS.KN:NEP_ETAZE`
- `SI.GURS.KN:NEP_HISNE_STEVILKE`
- `SI.GURS.KN:NEP_OST_OMEJITVE`
- `SI.GURS.KN:NEP_OST_POSEBNI_REZIMI`
- `SI.GURS.KN:NEP_OST_DEJANSKE_RABE`
- `SI.GURS.KN:NEP_OST_NAMENSKE_RABE`
- `SI.GURS.KN:NEP_UREJENE_MEJE`
- `SI.GURS.KN:NEP_GRADBENE_PARCELE`

## 2. MNVP PIS WFS 2.0.0 (`https://ipi.eprostor.gov.si/wfs-si-mnvp-pa/wfs`)

Returned `HTTP/1.1 407 Proxy Authentication Required`:

- `SI.MNVP.PA:NRP_OPN`
- `SI.MNVP.PA:EUP_OPN`
- `SI.MNVP.PA:PEUP_OPN`
- `SI.MNVP.PA:OBM_PA_ZAKLJUCENI`

## 3. GURS DTS WMS 1.3.0 (`https://ipi.eprostor.gov.si/wms-si-gurs-dts/wms?service=WMS&version=1.3.0&request=GetCapabilities`)

Returned `HTTP/1.1 407 Proxy Authentication Required`.

## 4. ARSO WFS & ArcGIS REST

- `https://gis.arso.gov.si/geoserver/wfs?service=WFS&version=2.0.0&request=GetCapabilities` -> Returned 212-byte HTML maintenance notice (_"Nekateri deli GIS portala na ARSO so začasno nedostopni. Prosimo za razumevanje."_).
- `https://gis.arso.gov.si/arcgis/rest/services?f=json` -> Returned the same 212-byte HTML maintenance notice.
