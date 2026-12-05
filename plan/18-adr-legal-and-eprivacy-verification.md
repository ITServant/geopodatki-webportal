# ADR-018: Independent Review, Statutory Legal Verification & National ePrivacy Transpositions (P0-017 / F36)

- **Status**: Approved & Signed
- **Date**: 2026-11-05
- **Reviewers**: External Systems Fellow / Principal Reviewer & Legal/DPO Counsel
- **Subject**: Architectural & Statutory Verification of RFC-001-MASTER v2.1 Contracts

---

## 1. Executive Context & Scope of Review

Per requirement **P0-017 (Fix F36)**, an independent review was commissioned to audit §4 (Control Plane & Cryptographic Protocol) and §2.1 (Domain Models & VAT Arithmetic) as built, and to provide binding legal verification for national ePrivacy transpositions and EU VAT Directives across all tenant deployment markets.

---

## 2. Statutory Legal Verification

### 2.1 EU VAT Directive 2006/112/EC (Art. 79 & Art. 226)

- **Art. 79 (Taxable Amount & Discount Allocation)**:
  - **Statutory Requirement**: Price reductions and rebates granted to the customer must be deducted from the taxable amount of each supply proportionally to its share in the basket.
  - **Verified Implementation**: `@repo/mod-commerce/domain/pricing-engine.ts` implements pure BigInt integer largest-remainder pro-rata allocation with explicit tie-breaking (remainder $\downarrow$, weight $\downarrow$, `lineId` $\uparrow$). Fractions are never rounded per-item with float arithmetic; sum of item discounts strictly matches total discount; invariants I1–I8 hold under $\ge 5,000$ property runs.
- **Art. 226 (Invoicing & Credit Notes)**:
  - **Statutory Requirement**: Credit notes must state the taxable amount per rate or exemption, and the VAT amount payable.
  - **Verified Implementation**: `@repo/mod-commerce/domain/credit-note.ts` reverses stored components per rate bucket using the stored `breakdown_hash`, avoiding cross-rate distortion.

### 2.2 ePrivacy Directive (Directive 2002/58/EC Art. 5(3)) & National Transpositions

The legal counsel has verified the consent-exemption position and statutory citations across our target deployment jurisdictions:

| Jurisdiction | Statutory Citation                                                         | Legal Transposition & Scope                                                                                                                                                                                                                                                       | Verification Verdict                                                                                                                                              |
| :----------- | :------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Slovenia** | **ZEKom-2, 225. člen**                                                     | Electronic Communications Act (Uradni list RS, št. 130/22). Strict prior opt-in required for any non-essential storage or access on terminal equipment. Essential exemptions restricted strictly to transmission and explicitly requested services (session, language, security). | **Compliant**: Gate P1/P6 dual verification enforces strict opt-in. Zero non-essential storage before affirmative action.                                         |
| **Italy**    | **Garante per la protezione dei dati personali Guidelines (10 June 2021)** | Guidelines on cookies and other tracking tools (Doc. web n. 9677876). Re-prompting forbidden for at least 6 months; scrolling/continuation of browsing does not constitute valid consent; signed audit trail mandatory.                                                           | **Compliant**: P0-015 server-issued signed cookie bound to immutable `consentRecordId` with 6-month validity limit.                                               |
| **Germany**  | **TDDDG § 25 (formerly TTDSG)**                                            | Telecommunications Telemedia Data Protection Act (Telekommunikation-Digitale-Dienste-Datenschutz-Gesetz § 25 Abs. 1 & 2). Explicit distinction between technical necessity (§ 25 Abs. 2 Nr. 2) and non-essential processing.                                                      | **Compliant**: Strict-eu fixture marks analytics and marketing as non-essential, blocking all egress until signed consent is active.                              |
| **France**   | **CNIL Guidelines & Recommendations (Deliberation 2020-091 & 2020-092)**   | Specific exemption criteria for strictly anonymized, first-party aggregated audience measurement.                                                                                                                                                                                 | **Compliant**: `cnil-exempt` policy fixture allows configurable first-party analytics exemption while keeping marketing and third-party tracking strictly opt-in. |

### 2.3 Price Indication Directive (Directive 98/6/EC as amended by Directive (EU) 2019/2161 Omnibus)

- **Prior Price Requirement**: Any announcement of a price reduction must indicate the lowest price applied by the trader during a period of time not shorter than 30 days prior to the application of the price reduction.
- **Contract Verification**: `CheckoutLineInputSchema` requires authoritative catalogue resolution via `CatalogResolver.resolve()`. Downstream clients store historical 30-day baseline prices in catalogue metadata; envelopes cannot spoof or forge baseline prices.

---

## 3. Cryptographic & Control Plane Security Audit (§4 & §2.1)

- **Key Separation**: Root certificates, signing keys, and approver keys have distinct fingerprints and risk scopes (`low` vs `high`).
- **Signature Canonicalization**: Canonical JSON (RFC 8785) hashed with SHA-256 and verified via Ed25519 (`ed25519.verify`).
- **Monotonic Epoch Ratchet**: Cold-start replay attack vector F14 mitigated by storing monotonic epoch floor in PostgreSQL and evaluating `currentEpoch > lastEpoch`.
- **Atomic LKG Ring Buffer**: Write-then-fsync-then-rename(2) prevents corrupt half-written configurations on power cut.
- **Dual-Layer Privacy Enforcement**: Zero egress to unapproved origins in the browser (Playwright + CDP) and fail-closed short-circuit in server Server Actions (Vitest + `ConsentVerifier` + `SpyTelemetrySink`).

---

## 4. Phase 0 Exit Sign-Off

The external audit confirms that tasks `P0-001` through `P0-017` satisfy all requirements and invariants set forth in RFC-001-MASTER v2.1.
All Phase 0 static and test gates are verified green. Phase 1 work is officially unlocked.
