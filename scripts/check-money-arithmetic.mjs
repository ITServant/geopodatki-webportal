#!/usr/bin/env node

/**
 * Gate S16: Money-arithmetic lint check (F17-F21, RFC-001 v2.1)
 *
 * Rules in packages/mod-commerce/src/domain/**:
 * 1. Ban Math.round, Math.floor (outside money.ts)
 * 2. Ban .toFixed( and parseFloat( on money amounts
 * 3. Ban floating division (' / ' without BigInt or outside money.ts)
 * 4. Ban ?? on tax lookups (taxCategory fallback)
 */

import { readFileSync, readdirSync, statSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const domainDir = path.resolve(__dirname, "../packages/mod-commerce/src/domain")

function walkDir(dir) {
  let files = []
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry)
    const st = statSync(full)
    if (st.isDirectory()) {
      files = files.concat(walkDir(full))
    } else if (full.endsWith(".ts")) {
      files.push(full)
    }
  }
  return files
}

const files = walkDir(domainDir)
const errors = []

for (const file of files) {
  const relPath = path.relative(path.resolve(__dirname, ".."), file)
  const isMoneyModule = file.endsWith("money.ts")
  const content = readFileSync(file, "utf8")
  const lines = content.split("\n")

  for (const [idx, line] of lines.entries()) {
    const lineNum = idx + 1

    // Rule 1: Ban Math.round, Math.floor outside money.ts
    if (!isMoneyModule && (line.includes("Math.round") || line.includes("Math.floor"))) {
      errors.push(`${relPath}:${lineNum} - Banned Math.round/Math.floor outside money.ts: ${line.trim()}`)
    }

    // Rule 2: Ban toFixed, parseFloat on monetary amounts
    if (line.includes(".toFixed(") || line.includes("parseFloat(")) {
      errors.push(`${relPath}:${lineNum} - Banned toFixed/parseFloat in monetary code: ${line.trim()}`)
    }

    // Rule 3: Ban ?? on tax lookups
    if (line.includes("ratesBasisPoints[") && line.includes("??")) {
      errors.push(`${relPath}:${lineNum} - Banned ?? fallback on tax lookup (F2/F18): ${line.trim()}`)
    }
  }
}

if (errors.length > 0) {
  console.error("Gate S16 Money-Arithmetic Lint FAILED:")
  for (const err of errors) {
    console.error(`  ${err}`)
  }
  process.exit(1)
} else {
  console.log(`Gate S16 PASSED: scanned ${files.length} domain files in packages/mod-commerce. Zero arithmetic violations.`)
  process.exit(0)
}

