# Upstream WFS/WMS Schema Probe Status

- **Probe Timestamp:** 2026-12-05T15:32:02+01:00
- **Result:** All 16 upstream endpoints returned `HTTP/1.1 407 Proxy Authentication Required` (`Server: Apache`, TLS endpoint `163.159.10.119:443`, cert `*.eprostor.gov.si` / Ministrstvo za digitalno preobrazbo).
- **Action Required:** Re-run the probe script below once `ipi.eprostor.gov.si` is reachable without HTTP 407 (or with authorized eProstor credentials/network) before writing Drizzle schemas for `geopodatki_geo`.

## Attempted Endpoints

### GURS KN WFS 2.0.0 (`https://ipi.eprostor.gov.si/wfs-si-gurs-kn/wfs`)
- `SI.GURS.KN:NEP_PARCELE` -> HTTP 407
- `SI.GURS.KN:NEP_STAVBE` -> HTTP 407
- `SI.GURS.KN:NEP_DELI_STAVB` -> HTTP 407
- `SI.GURS.KN:NEP_ETAZE` -> HTTP 407
- `SI.GURS.KN:NEP_HISNE_STEVILKE` -> HTTP 407
- `SI.GURS.KN:NEP_OST_OMEJITVE` -> HTTP 407
- `SI.GURS.KN:NEP_OST_POSEBNI_REZIMI` -> HTTP 407
- `SI.GURS.KN:NEP_OST_DEJANSKE_RABE` -> HTTP 407
- `SI.GURS.KN:NEP_OST_NAMENSKE_RABE` -> HTTP 407
- `SI.GURS.KN:NEP_UREJENE_MEJE` -> HTTP 407
- `SI.GURS.KN:NEP_GRADBENE_PARCELE` -> HTTP 407

### MNVP PA WFS 2.0.0 (`https://ipi.eprostor.gov.si/wfs-si-mnvp-pa/wfs`)
- `SI.MNVP.PA:NRP_OPN` -> HTTP 407
- `SI.MNVP.PA:EUP_OPN` -> HTTP 407
- `SI.MNVP.PA:PEUP_OPN` -> HTTP 407
- `SI.MNVP.PA:OBM_PA_ZAKLJUCENI` -> HTTP 407

### GURS DTS WMS 1.3.0 (`https://ipi.eprostor.gov.si/wms-si-gurs-dts/wms`)
- `GetCapabilities` -> HTTP 407
