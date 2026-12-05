# 16 — Key Ceremony & Trust Infrastructure Runbook (RFC-001 v2.1)

> **MANDATE**: Cryptographic root and signing key lifecycle operations for the Control Plane (F14, F15, F16, F35).  
> Covers root key generation, signing certificate issuance, routine rotation with overlap, and emergency revocation.

---

## 1. Key Topology & Roles

```mermaid
flowchart TB
    R["Root Keys (Offline, Hardware-Backed 2-of-3)\nPinned in Docker image: TRUST_ROOTS (>=2 for rotation)"] -->|"signs"| C["SigningCertificate\nkid, publicKey, validity (<=90d), scope, maxRiskClass"]
    R -->|"signs"| L["RevocationList (CRL)\nserial (monotonic), revokedKids[compromisedSince], minEpochByTenant"]
    A["Approver Keys (Security Officer HSM)"] -->|"co-signs when riskClass = high"| E["ConfigEnvelope"]
    C -->|"signs"| E
```

| Role             | Key Type | Location                       | Lifetime                    | Responsibility                                                               |
| :--------------- | :------- | :----------------------------- | :-------------------------- | :--------------------------------------------------------------------------- |
| **Root Key**     | Ed25519  | Air-gapped HSMs (2-of-3 split) | 3–5 years                   | Issues intermediate certificates and CRLs. Never signs envelopes directly.   |
| **Signing Key**  | Ed25519  | Control Plane Vault / KMS      | 90 days (rotates every 60d) | Signs tenant `ConfigEnvelope` payloads. Scope limited to authorized tenants. |
| **Approver Key** | Ed25519  | Security Officer FIDO2/HSM     | 1 year                      | Co-signs high-risk structural changes and guardrail expansions.              |

---

## 2. Ceremony 1: Root Key Pair Generation & Pinning

### 2.1 Air-gapped Generation (2-of-3 Custodians)

```bash
# Executed on an air-gapped machine running tails/live Linux with hardware RNG
openssl genpkey -algorithm ed25519 -out root-2026-primary.key
openssl pkey -in root-2026-primary.key -pubout -out root-2026-primary.pub

# Export raw 32-byte public key in base64
openssl pkey -in root-2026-primary.pub -pubout -outform DER | tail -c 32 | base64
```

### 2.2 Image Pinning

Root public keys are pinned directly into `packages/core/src/config/trust-roots.ts`. Every container image requires at least **two** valid root keys (`root-primary` and `root-secondary`) to ensure overlapping trust transitions without mass redeploys.

---

## 3. Ceremony 2: Intermediate Signing Certificate Issuance

Signing certificates are issued by an air-gapped root ceremony every 60 days, with a 90-day maximum lifetime (guaranteeing $\ge 30$ days overlap).

### 3.1 Certificate Canonical Payload

```json
{
  "kid": "sig-2026-q4-a",
  "publicKeyB64": "<32-byte Ed25519 public key base64>",
  "notBefore": "2026-11-01T00:00:00Z",
  "notAfter": "2027-01-30T00:00:00Z",
  "scope": "*",
  "maxRiskClass": "high",
  "rootKid": "root-2026-primary"
}
```

### 3.2 Root Signature

The canonical JSON is signed with the primary root private key:

```bash
# Domain-separated signing input: canonical JSON
# Output placed into rootSigB64
```

---

## 4. Ceremony 3: Routine Signing Key Rotation (Zero-Downtime Overlap)

1. **T-30 Days**: Issue next signing key certificate (`sig-2026-q1-b`). Both old and new certificates are active and valid.
2. **T-15 Days**: Control Plane begins signing new envelopes using `sig-2026-q1-b`. Downstream kernels verify against either certificate seamlessly.
3. **T+0 Days**: Old certificate (`sig-2026-q4-a`) reaches `notAfter`. All downstream LKGs already hold envelopes signed by the new key.
4. **Result**: Zero downstream LKG invalidation.

---

## 5. Ceremony 4: Emergency Revocation (Key Compromise Runbook)

If a signing private key is exposed:

### 5.1 Determine Compromise Timestamp

Identify the exact earliest time of compromise (`compromisedSince`, e.g. `2026-11-05T10:00:00Z`).

### 5.2 Issue and Sign Revocation List (CRL)

```json
{
  "serial": 104,
  "issuedAt": "2026-11-05T10:30:00Z",
  "revoked": [
    {
      "kid": "sig-2026-compromised",
      "compromisedSince": "2026-11-05T10:00:00Z"
    }
  ],
  "minEpochByTenant": {
    "tenant-alpha": 42
  },
  "rootKid": "root-2026-primary"
}
```

### 5.3 Downstream Kernel Behavior (Gate P14 Invariant)

1. **Pre-Compromise Snapshots**: Any LKG snapshot issued **before** `compromisedSince` remains valid. Existing deployments continue serving without emergency outage.
2. **Post-Compromise Envelopes**: Any envelope issued **at or after** `compromisedSince` with the revoked `kid` is rejected immediately.
3. **LKG Ring Fallback**: Pods reject the compromised envelope, fall back to the next ring entry (`lkg-2`), and report healthy.
4. **Issue Replacement**: Control Plane signs replacement envelopes using an uncompromised signing key.
