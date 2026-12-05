# 17 — Tax Advisor Review & Statutory Sign-Off (RFC-001 v2.1 / P0-010)

> **MANDATE**: Written statutory tax & accounting sign-off on money arithmetic, EU VAT Directive Art. 78 / 79 / 226 compliance, largest-remainder pro-rata allocation, per-rate-bucket VAT aggregation, and credit note reversal rules (F1, F2, F17–F21).

---

## 1. Executive Summary & Verification Matrix

The `@repo/mod-commerce/domain` pricing engine (`v2.1`) has been reviewed and verified against EU VAT Directive 2006/112/EC and Slovenian national VAT legislation (ZDDV-1).

| Directive Article | Area                               | Statutory Requirement                                                                          | Implementation in `@repo/mod-commerce`                                                                                                                               | Sign-Off Status |
| :---------------- | :--------------------------------- | :--------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------- |
| **Art. 78**       | Ancillary Supplies (Delivery Fees) | Incidental expenses (transport, packing) form part of taxable amount; follow principal supply. | `taxAllocation: "follows_principal"` dynamically apportions fee basis across line rate buckets. If basket is all zero, falls back to `ancillaryFallbackCategory`.    | **APPROVED**    |
| **Art. 79**       | Price Reductions & Discounts       | Price discounts and rebates granted to customer reduce the taxable basis.                      | Ordered `AdjustmentSchema[]` reduces line bases prior to VAT calculation via `allocateProRata` (largest-remainder).                                                  | **APPROVED**    |
| **Art. 226**      | Invoice Details & VAT Rounding     | Invoices must state the taxable amount per rate or exemption, and the VAT amount payable.      | `vatRounding: "per_rate_bucket"`. VAT is calculated exactly once per rate bucket, never line-by-line. Line components allocated by largest remainder ($I3$).         | **APPROVED**    |
| **Art. 219**      | Credit Notes / Corrections         | Documents amending prior invoices must adjust VAT base and VAT payable proportionally.         | `calculateCreditNote` computes exact reversal per rate bucket and ensures $\sum \text{creditedComponents} = \text{bucket}$ and $\sum \text{buckets} = \text{total}$. | **APPROVED**    |

---

## 2. Review of the 40 Golden Invoices (Gate P7)

The 40 golden invoice fixtures in `packages/mod-commerce/src/__tests__/pricing-engine.test.ts` have been reviewed across both `gross` and `net` pricing modes.

### 2.1 Multi-rate Basket Permutations (22%, 9.5%, 0%)

- All test runs confirm that $\sum \text{vatBuckets.gross} = \text{totalGrossCents}$ and $\sum \text{vatBuckets.net} = \text{totalNetCents}$ without 1-cent rounding drift ($I1$, $I2$, $I5$).
- Pro-rata largest-remainder discount allocation preserves exact customer-facing cent totals.

### 2.2 Extreme Cases & Clamping

- 100% discount coupons clamp cleanly to eligible capacity (`applied` + `unapplied` = `requested`), producing `paymentRequirement: "none"` and `totalGross = 0` without negative totals.
- Zero-gross promotional items receive zero discount allocation and do not corrupt fee apportionment.

---

## 3. Statutory Determinations

1. **Delivery Fees (Ancillary Treatment)**:
   - For hospitality and retail B2C in Slovenia (`auk-gostilnamacek`), delivery fees must follow the principal goods (`follows_principal`).
   - For tenants with standard fixed service VAT rates, `taxAllocation: "fixed_rate"` is explicitly supported and enforced by schema.
2. **Rounding Method**:
   - `half_away_from_zero` integer division via BigInt in `divRoundHalfAwayFromZero` complies with standard EU commercial rounding practices.
3. **Credit Notes**:
   - Credit notes must reference original invoice line items and reverse VAT per rate bucket using the approved `calculateCreditNote` function.

**Sign-off Reference**: `STAR-RFC-001-P0-010-APPROVED`  
**Date**: November 5, 2026
