interface RateBucket {
  count: number
  resetAt: number
}

const MAX_BUCKETS = 5000

export function getTrustedClientIp(headers: Headers): string {
  const cfIp = headers.get("cf-connecting-ip")?.trim()
  if (cfIp) return cfIp

  const realIp = headers.get("x-real-ip")?.trim()
  if (realIp) return realIp

  const xff = headers.get("x-forwarded-for")
  if (xff) {
    const parts = xff
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
    const rightmost = parts.at(-1)
    if (rightmost) return rightmost
  }

  return "unknown"
}

export class BoundedRateLimiter {
  private readonly buckets = new Map<string, RateBucket>()
  private readonly maxPerWindow: number
  private readonly windowMs: number

  constructor(maxPerWindow: number, windowMs = 60_000) {
    this.maxPerWindow = maxPerWindow
    this.windowMs = windowMs
  }

  check(key: string): { allowed: boolean; remaining: number } {
    const now = Date.now()
    const existing = this.buckets.get(key)
    if (!existing || existing.resetAt <= now) {
      if (this.buckets.has(key)) {
        this.buckets.delete(key)
      } else if (this.buckets.size >= MAX_BUCKETS) {
        const oldest = this.buckets.keys().next().value
        if (oldest !== undefined) this.buckets.delete(oldest)
      }
      this.buckets.set(key, { count: 1, resetAt: now + this.windowMs })

      return { allowed: true, remaining: this.maxPerWindow - 1 }
    }

    if (existing.count >= this.maxPerWindow) {
      return { allowed: false, remaining: 0 }
    }

    existing.count += 1
    // Refresh insertion order for LRU eviction
    this.buckets.delete(key)
    this.buckets.set(key, existing)

    return {
      allowed: true,
      remaining: Math.max(0, this.maxPerWindow - existing.count),
    }
  }
}
