# Database Migration & Rollback Runbook (Kernel v2.1)

**Applies to**: `packages/db`, Coolify pre-deploy pipeline, PostgreSQL 16  
**Related Specs**: RFC-001-MASTER §3, Gate S11, Task P2-010

---

## 1. Overview & Golden Rule

All database schema modifications are partitioned by module schema (`mod_commerce`, `mod_consent`, `mod_geo`, `mod_forms`, `client`, `core`) and run strictly in **`expand`** (additive, N-1 compatible) or **`contract`** (destructive) phases.

> **Golden Rule**: Coolify executes `scripts/coolify-pre-deploy-migrate.mjs` **BEFORE** traffic switches to the new container. If any migration fails, the pre-deploy step exits `1`, Coolify aborts the deploy, and running traffic stays on previous healthy containers without downtime.

---

## 2. Pre-Deploy Migration Flow

```
[Coolify Build Image]
        │
        ▼
[Pre-Deploy Hook: scripts/coolify-pre-deploy-migrate.mjs]
        ├── 1. Acquire postgres advisory lock (842041289)
        ├── 2. Query core.migration_ledger for applied migrations
        ├── 3. Execute unapplied migrations in topological DAG order (core -> consent -> commerce -> geo -> forms -> client)
        │
    ┌───┴──────────────────────────┐
    ▼ (Success: Exit 0)            ▼ (Failure: Exit 1)
[Activate New Containers]     [Abort Deploy & Alert]
                                   │
                                   └── Traffic stays on previous containers (N-1 compatible)
```

---

## 3. Failure Modes & Incident Runbook

### Incident: Migration $k$ of $n$ Fails During Pre-Deploy

#### 1. Immediate Impact Assessment

- **User Impact**: ZERO. Existing containers are serving traffic; Coolify aborted deployment.
- **State**: Migrations $1 \dots (k-1)$ are committed and `applied`. Migration $k$ rolled back via PostgreSQL transaction and marked `failed` in `core.migration_ledger`. Migrations $(k+1) \dots n$ were never executed.
- **N-1 Safety**: Because all migrations in regular deployment are `expand` (additive), existing code running on $(k-1)$ schema operates without disruption.

#### 2. Diagnosis Commands

Connect to the database via `psql` or Coolify console:

```sql
-- 1. Inspect failed migration record
SELECT id, module, module_version, status, started_at, error
FROM core.migration_ledger
WHERE status = 'failed'
ORDER BY started_at DESC
LIMIT 5;

-- 2. Inspect active locks (verify advisory lock 842041289 was released)
SELECT pid, mode, granted
FROM pg_locks
WHERE locktype = 'advisory' AND objid = 842041289;
```

#### 3. Recovery Procedure (Fix-Forward)

1. Identify the SQL syntax or constraint violation in the failed migration file.
2. Fix the migration script in source control.
3. Commit with a patch:
   ```bash
   git commit -m "fix(db): resolve syntax error in <migration_id> (P2-010)"
   ```
4. Push to branch and trigger Coolify redeploy.
5. Migration runner will find migrations $1 \dots (k-1)$ already `applied` and skip them, re-execute fixed migration $k$, then proceed to $(k+1) \dots n$.

---

## 4. Contract Phase Safety & Backups

Contract migrations (e.g. dropping columns or deprecated tables) are **forbidden** in standard CD runs and require explicit manual authorization:

1. **Pre-Contract Backup**: Coolify executes a targeted snapshot:
   ```bash
   pg_dump -Fc -h 192.168.200.238 -U $DATABASE_USERNAME -d $DATABASE_NAME -f /backup/pre-contract-$(date +%s).dump
   ```
2. **Readiness Gate**: Ensure zero replicas are running version $N-1$ before executing `phase = "contract"`.
3. **Execution**: Pass `--allow-contract` explicitly to the migration runner.
