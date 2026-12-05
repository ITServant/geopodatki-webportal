import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs"
import path from "node:path"

import type { SignedEnvelope } from "./envelope.js"
import { type VerificationContext, verifySignedEnvelope } from "./verify.js"

export interface LkgRingOptions {
  storageDir: string
  ringSize?: number // default 3
}

export class LkgRingManager {
  private readonly storageDir: string
  private readonly ringSize: number

  constructor(opts: LkgRingOptions) {
    this.storageDir = opts.storageDir
    this.ringSize = opts.ringSize ?? 3
    if (!existsSync(this.storageDir)) {
      mkdirSync(this.storageDir, { recursive: true })
    }
  }

  private verifySnapshot(
    parsed: unknown,
    ctx: VerificationContext
  ): SignedEnvelope | null {
    const result = verifySignedEnvelope(parsed, ctx)
    if (result.ok) {
      return parsed as SignedEnvelope
    }

    // Under RFC §4.1.2 (F35), LKG snapshots remain valid in the stale window (up to 7 days after expiresAt)
    if (
      result.reason === "ENVELOPE_EXPIRED" &&
      typeof parsed === "object" &&
      parsed !== null &&
      "payload" in parsed
    ) {
      const payload = (parsed as { payload?: { expiresAt?: string } }).payload
      if (payload?.expiresAt) {
        const nowMs = ctx.now ? ctx.now.getTime() : Date.now()
        const expiresAtMs = Date.parse(payload.expiresAt)
        const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000
        if (nowMs < expiresAtMs + SEVEN_DAYS_MS) {
          return parsed as SignedEnvelope
        }
      }
    }

    return null
  }

  /**
   * Atomic snapshot persistence:
   * write(tmp) -> fsync -> rename(2) into slot
   */
  public saveSnapshot(envelope: SignedEnvelope): void {
    const rawJson = JSON.stringify(envelope, null, 2)
    const tmpPath = path.join(
      this.storageDir,
      `lkg-tmp-${Date.now()}-${Math.random().toString(36).slice(2)}.json`
    )

    try {
      // 1. Write tmp
      writeFileSync(tmpPath, rawJson, "utf8")

      // 2. fsync
      const fd = openSync(tmpPath, "r+")
      try {
        fsyncSync(fd)
      } finally {
        closeSync(fd)
      }

      // Rotate existing slots down: lkg-2 -> lkg-3, lkg-1 -> lkg-2
      for (let i = this.ringSize - 1; i >= 1; i--) {
        const src = path.join(this.storageDir, `lkg-${i}.json`)
        const dst = path.join(this.storageDir, `lkg-${i + 1}.json`)
        if (existsSync(src)) {
          try {
            renameSync(src, dst)
          } catch {
            // ignore rotation error on slot shift
          }
        }
      }

      // 3. rename(2) into lkg-1.json atomically
      const slot1 = path.join(this.storageDir, "lkg-1.json")
      renameSync(tmpPath, slot1)
    } catch (error) {
      if (existsSync(tmpPath)) {
        try {
          unlinkSync(tmpPath)
        } catch {
          // ignore cleanup error
        }
      }
      throw error
    }
  }

  /**
   * Scans ring entries 1..N and returns the newest valid snapshot.
   * If a snapshot's signing key is revoked after its issuedAt, it stays valid.
   * If a snapshot was issued after compromisedSince, it is skipped in favor of the next ring entry.
   */
  public loadNewestValid(ctx: VerificationContext): SignedEnvelope | null {
    for (let i = 1; i <= this.ringSize; i++) {
      const slotPath = path.join(this.storageDir, `lkg-${i}.json`)
      if (!existsSync(slotPath)) continue

      try {
        const content = readFileSync(slotPath, "utf8")
        const parsed = JSON.parse(content)
        const valid = this.verifySnapshot(parsed, ctx)
        if (valid) return valid
      } catch {
        // corrupted or unreadable slot: skip to next
        continue
      }
    }

    return null
  }
}
