export const MAX_CENTS = 10_000_000_000 // 100,000,000.00; keeps n * 10_000 < 2^53

export class MoneyRangeError extends RangeError {
  readonly kind = "MoneyRangeError" as const

  constructor(label: string, value: number) {
    super(`[mod-commerce] ${label} out of range: ${value}`)
  }
}

export function assertCents(n: number, label: string): void {
  if (!Number.isSafeInteger(n) || n < 0 || n > MAX_CENTS) {
    throw new MoneyRangeError(label, n)
  }
}

/** round(n / d), ties away from zero, integer arithmetic only. d must be > 0. */
export function divRoundHalfAwayFromZero(n: number, d: number): number {
  if (!Number.isSafeInteger(n) || !Number.isSafeInteger(d) || d <= 0) {
    throw new MoneyRangeError("divRound operands", n)
  }
  const bigN = BigInt(n)
  const bigD = BigInt(d)
  const absN = bigN < 0n ? -bigN : bigN
  const q = (2n * absN + bigD) / (2n * bigD)

  return Number(bigN < 0n ? -q : q)
}

/**
 * Largest-remainder allocation of `total` over `weights`.
 * - cap: true  → total is limited to Σweights and no share exceeds its weight (discounts).
 * - cap: false → total is distributed in full (fees, VAT components).
 * Ties: remainder desc, weight desc, index asc. Callers pass weights in canonical (lineId) order.
 */
export function allocateProRata(
  total: number,
  weights: readonly number[],
  opts?: { cap?: boolean }
): number[] {
  assertCents(total, "allocate.total")
  for (const [i, weight] of weights.entries()) {
    assertCents(weight!, `allocate.weights[${i}]`)
  }
  const sum = weights.reduce((a, b) => a + b, 0)
  if (total === 0 || sum === 0) {
    return weights.map(() => 0)
  }

  const shouldCap = opts?.cap ?? true
  const T = BigInt(shouldCap ? Math.min(total, sum) : total)
  const S = BigInt(sum)
  const shares = weights.map((w) => Number((T * BigInt(w)) / S))
  const rems = weights.map((w) => (T * BigInt(w)) % S)
  let left = Number(T) - shares.reduce((a, b) => a + b, 0)

  const order = weights
    .map((_, i) => i)
    .sort((i, j) => {
      const remI = rems[i]
      const remJ = rems[j]
      if (remI !== remJ) {
        return (remI ?? 0n) > (remJ ?? 0n) ? -1 : 1
      }
      const weightI = weights[i] ?? 0
      const weightJ = weights[j] ?? 0
      if (weightI !== weightJ) {
        return weightJ - weightI
      }

      return i - j
    })

  for (const i of order) {
    if (left === 0) {
      break
    }
    const rem = rems[i]
    if (rem === 0n) {
      break // remaining indices have no fractional part
    }
    shares[i] = shares[i]! + 1
    left -= 1
  }

  if (left !== 0) {
    throw new MoneyRangeError("allocate.residual", left)
  }

  return shares
}
