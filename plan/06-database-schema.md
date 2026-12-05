# 06 — Database Schema & Migration Kernel

## 1. Decentralized Migration Architecture

To eliminate merge conflicts during client backports, `packages/db` acts strictly as an execution runner and audit ledger. Database migrations live inside individual domain packages:

```text
packages/mod-commerce/src/migrations/
  ├── 20261105000001_commerce_orders.ts
  └── 20261105000002_commerce_idempotency.ts
packages/mod-consent/src/migrations/
  └── 20261105000001_consent_audit.ts
```

## 2. Core Migration Ledger Protocol

All migrations are tracked in PostgreSQL under the `core` schema:

```sql
CREATE SCHEMA IF NOT EXISTS core;

CREATE TABLE IF NOT EXISTS core.migration_ledger (
  id VARCHAR(128) PRIMARY KEY,       -- e.g. "mod-commerce:20261105000001_commerce_orders"
  module_id VARCHAR(64) NOT NULL,    -- "mod-commerce"
  name VARCHAR(128) NOT NULL,
  checksum VARCHAR(64) NOT NULL,     -- sha256 of migration file
  phase VARCHAR(16) NOT NULL,        -- "expand" | "contract"
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  execution_ms INTEGER NOT NULL
);
```

## 3. Migration Runner Protocol (Gate S11)

- **Single Runner Advisory Lock**: Migration runner acquires `pg_advisory_lock(hash("migration_runner"))` with explicit `lock_timeout = '10s'`.
- **Atomic Transactions**: Each migration runs in its own transaction, writing the ledger row in the same transaction.
- **N-1 Backward Compatibility**: Forward-only expand/contract migrations. New columns must be nullable or carry default values so previous application replicas operate without disruption.
- **Immutability Check**: Gate S8 verifies git history with `fetch-depth: 0` to reject modifications to previously applied migration files.
