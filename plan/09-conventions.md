# 09 — Engineering Conventions & Operational Hygiene

## 1. Codebase & Language Standards

- **Identifiers**: English `camelCase` for variables, functions, and object keys; `PascalCase` for types, interfaces, React components, and Zod schemas; `SCREAMING_SNAKE_CASE` for global constants.
- **I18n Content**: All internal code identifiers and database columns are strictly in English. Customer-facing text lives in translation catalogs or Strapi CMS entries.
- **Strict Typing**: TypeScript `strict: true` across all packages. Avoid `any` and untyped type assertions.

## 2. Conventional Commits & Trailer Protocols

- Commit messages must follow Conventional Commits: `<type>(<scope>): <subject>`
  - Accepted types: `feat`, `fix`, `docs`, `refactor`, `perf`, `test`, `chore`, `revert`.
  - Scopes: Package name or `global`.
- Task commits must reference their Phase task ID (e.g. `feat(global): implement P0-001 catalog centralization`).
- Environment variables added or modified must be noted in commit body as `env.VARIABLE_NAME` for automated changelog extraction.

## 3. Package Management & Catalog Protocol

- All shared dependencies across workspace packages must use `catalog:` references in `package.json` (`zod`, `typescript`, `vitest`, `next`, `react`, `react-dom`, `@types/node`).
- Single-instance resolution of `@repo/core` and `@repo/*` enforced by Gate S12.
- Lockfile modifications must remain deterministic (`.gitattributes` linguist-generated).

## 4. Flake Budget & Gate Stability Policy (Section 5.3)

- Runtime test gates (P1–P6, P9–P12) execute with `retries: 0` in CI.
- A test failure is classified as a defect, not an acceptable flake.
- Flaky tests require an immediate incident report in `plan/14-incidents.md` and resolution within 24 hours.
- A gate becomes strictly blocking only after 50 consecutive green runs on the pinned CI runner.
