# 10 — Master Execution Tracker Index

> **`geopodatki.si` Project Tracker:** Project phases (`Phase 0`, `Phase 0.5`, `Phase 1a`, `Phase 1b`, `Phase 1.5`, `Phase 2–5`), blockers (`B1–B14`), and exit criteria live in [`docs/IMPLEMENTATION_PLAN.md`](../docs/IMPLEMENTATION_PLAN.md).

The authoritative, single source of truth for all upstream kernel execution tasks, gate checklists, and commit hashes is maintained directly in **Section 7** of the Master RFC:

👉 **[Master Platform Execution Tracker (`rfc-core-standardization-and-modular-harvesting.md#7-master-execution-tracker--phase-by-phase-tasklist`)](./rfc-core-standardization-and-modular-harvesting.md#7-master-execution-tracker--phase-by-phase-tasklist)**

## Summary of Phases

| Phase       | Title                                                       | Gate Criteria                                       | Status             |
| :---------- | :---------------------------------------------------------- | :-------------------------------------------------- | :----------------- |
| **Phase 0** | Contract Freeze, Math Hardening & Governance Setup          | Gates S1–S5, S8, S9, S11, S12, S16, P6–P8, P13, P14 | **IN PROGRESS**    |
| **Phase 1** | Boundary Hardening, Migration Kernel & Static Gates         | Gates S1–S16, P1–P8, P10–P12                        | BLOCKED BY PHASE 0 |
| **Phase 2** | Control Plane Runtime, Secret Isolation & Background Worker | Full Gate Matrix (S1–S16, P1–P16)                   | BLOCKED BY PHASE 1 |
| **Phase 3** | Downstream Migration, Changesets & Backport Rollout         | Bidirectional parity verified                       | BLOCKED BY PHASE 2 |

## Governance Protocol

- Every PR addressing a task must update its checkbox (`[ ]` $\to$ `[x]`) in Section 7 of `rfc-core-standardization-and-modular-harvesting.md`.
- No phase may unlock until its preceding exit gates are 100% green in automated CI.
