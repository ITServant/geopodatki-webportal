#!/usr/bin/env bash
set -euo pipefail

echo "=========================================================="
echo "Running All Static Architecture & Security Gates (S1–S16)"
echo "=========================================================="

echo "-> [Gate S1] Domain & App-Shell Isolation (ESLint)"
pnpm lint

echo "-> [Gate S2] Type Integrity (noImplicitAny, ban any)"
pnpm typecheck

echo "-> [Gate S3] No Environment in Packages (AST & Pattern Scan)"
node scripts/check-no-process-env.mjs

echo "-> [Gate S4] Module DAG & requires Closure"
node scripts/check-module-dag.mjs

echo "-> [Gate S5] Public API Surface & Serializability"
node scripts/check-api-surface.mjs

echo "-> [Gate S6] i18n Catalogue Parity"
node scripts/check-i18n-parity.mjs

echo "-> [Gate S7] Bundle Budget & Tree-Shake Delta"
node scripts/check-bundle-budget.mjs

echo "-> [Gate S8] Migration History Immutability"
node scripts/check-migrations.mjs

echo "-> [Gate S9] PII Redaction Behavioural Canary Suite"
pnpm --filter @repo/logging test

echo "-> [Gate S10] Strapi Meta-Schema Hash Gate"
node scripts/check-strapi-meta.mjs

echo "-> [Gate S11] Database Migration Ledger Runner Tests"
pnpm --filter @repo/db test

echo "-> [Gate S12] Single-Instance Invariant"
node scripts/check-single-instance.mjs

echo "-> [Gate S13] Envelope Guardrails & Authority Schema"
node scripts/check-envelope-guardrails.mjs

echo "-> [Gate S14] Production-Image Hygiene"
node scripts/check-image-hygiene.mjs

echo "-> [Gate S15] Registry & Lockfile Determinism"
node scripts/check-registry-resilience.mjs

echo "-> [Gate S16] Deterministic Money Arithmetic"
node scripts/check-money-arithmetic.mjs

echo "-> [Gate S17] De-Branding & Module Isolation"
node scripts/check-debrand.mjs

echo "=========================================================="
echo "ALL STATIC GATES S1–S16 PASSED SUCCESSFULLY"
echo "=========================================================="

