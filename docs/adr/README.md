# Architecture Decision Records (`geopodatki.si`)

| ADR                                                               | Title                                                                                 | Status   |
| :---------------------------------------------------------------- | :------------------------------------------------------------------------------------ | :------- |
| [0001](./0001-drop-strapi.md)                                     | Drop Strapi v5 & Replace with `mod-ops` + MDX-as-Code                                 | Accepted |
| [0002](./0002-command-model.md)                                   | Operator Command Model & Append-Only Audit (`mod-ops`)                                | Accepted |
| [0003](./0003-price-versioning.md)                                | Immutable `pricing.price_version` & `tax_regime` Versioning                           | Accepted |
| [0004](./0004-content-as-files.md)                                | MDX-as-Code Content & Build-Time Orama Search                                         | Accepted |
| [0005](./0005-dual-analytics.md)                                  | Dual Analytics: Anonymized Umami + Cookie-Free Checkout Attribution                   | Accepted |
| [0006](./0006-bank-transfer-and-offers.md)                        | Bank Transfer Checkout & Tokenized Custom Offers (`/ponudba/[token]`)                 | Accepted |
| [0007](./0007-non-vat-regime.md)                                  | Non-VAT Payer Regime (`nismo zavezanci za DDV`) & Threshold Switch                    | Accepted |
| [0008](./0008-single-parcel-report-pipeline.md)                   | Single `ParcelReportV1` Pipeline for Web, Vector PDF & GeoPackage (`EPSG:3794`)       | Proposed |
| [0009](./0009-artifact-entitlements-and-curiosity-gap-pricing.md) | Artifact-Level Entitlements, Per-EUP Deep OPN Gating & Curiosity-Gap Pricing          | Proposed |
| [0010](./0010-adaptive-legalization-regime-engine.md)             | Data-Driven Adaptive Legalization Regime Engine (`cadastre_meta.legalization_regime`) | Proposed |
| [0011](./0011-derived-spatial-intelligence-waves.md)              | Derived Spatial Intelligence: Wave A (Zero-Source) & Wave B (Open-Data Ingests)       | Proposed |
| [0012](./0012-minimax-api-furs-fiscalization.md)                  | Minimax API & FURS Fiscalization (ZDavPR) Dual-Path Invoicing Architecture            | Proposed |
| [0013](./0013-zero-ajpes-company-billing-and-sandbox-mode.md)     | Zero-AJPES 3-Tier Company Search, 3-Level Billing & `PAYMENT_MODE=test\|live` Mode    | Proposed |
