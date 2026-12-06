# 07 — Domain Layer Architecture & Hexagonal Ports

> **`geopodatki.si` Domain Packages:** `packages/mod-cadastre`, `packages/mod-accounting-minimax`, and `packages/mod-ops` (command registry, `ops.*`, `pricing.*`) follow the same hexagonal ports pattern; Strapi CMS adapters are replaced by MDX-as-code + `mod-ops` Drizzle repositories (`ADR-0001`, `ADR-0002`, `ADR-0004`).

## 1. Zero I/O Invariant in Domain Packages

All code residing in `packages/mod-*/src/domain/` must be 100% pure TypeScript:

- **Forbidden in Domain**:
  - `fetch()`, `XMLHttpRequest`, HTTP clients
  - `process.env` (banned by Gate S3)
  - `fs`, `path`, or local disk I/O
  - Database drivers (`pg`, `drizzle-orm`, `prisma`)
  - Random non-deterministic time (`new Date()` without injected clock)

## 2. Hexagonal Ports & Adapters

External systems and storage engines must implement pure interfaces defined in `packages/mod-*/src/ports/`:

```text
Domain Logic (Pricing, Cart, Tax, Routing, Forms)
       ▲
       │ Depends on pure interfaces
       ▼
Ports Layer (CatalogResolver, DeliveryQuoteProvider, TelemetrySink, Clock)
       ▲
       │ Implemented by concrete adapters
       ▼
Adapters (Postgres, OSRM, Strapi CMS, Meta CAPI, Umami)
```

## 3. The `Result<T, E>` Error Handling Pattern

Domain functions return deterministic values or error envelopes rather than throwing unhandled exceptions:

```typescript
import { type Result, ok, err } from "@repo/core/result"

export function executeBusinessRule(input: Input): Result<Output, DomainError> {
  if (!isValid(input)) {
    return err(new DomainError("INVALID_INPUT"))
  }
  return ok(calculate(input))
}
```

- Unrecoverable invariant violations (such as `MAX_CENTS` overflow or broken cryptographic chains) throw explicit branded errors (`MoneyRangeError`, `PricingInvariantError`) to trigger immediate fail-closed state.
