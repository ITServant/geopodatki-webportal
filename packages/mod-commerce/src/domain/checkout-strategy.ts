import { divRoundHalfAwayFromZero } from "./money.js"

export type CheckoutStrategyMode =
  | "quote_inquiry"
  | "deposit_reservation"
  | "direct_checkout"

export interface CheckoutStrategyInput {
  readonly mode: CheckoutStrategyMode
  readonly brandId: string
  readonly totalMinor: number
  readonly depositBps?: number
  readonly hasPaymentGateway: boolean
}

export interface CheckoutStrategyPlan {
  readonly mode: CheckoutStrategyMode
  readonly requiresPaymentGateway: boolean
  readonly immediateChargeMinor: number
  readonly initialStatus:
    | "INQUIRY_SUBMITTED"
    | "DEPOSIT_PENDING"
    | "PAYMENT_PENDING"
}

/**
 * Pluggable CheckoutStrategy:
 * - `quote_inquiry`: zero payment gateway required (default for rental availability requests).
 * - `deposit_reservation`: computes integer minor-unit deposit via depositBps.
 * - `direct_checkout`: requires active payment gateway for full amount.
 */
export function resolveCheckoutStrategy(
  input: CheckoutStrategyInput
): CheckoutStrategyPlan {
  if (!Number.isSafeInteger(input.totalMinor) || input.totalMinor < 0) {
    throw new RangeError("totalMinor must be a non-negative integer")
  }

  if (input.mode === "quote_inquiry") {
    return {
      mode: "quote_inquiry",
      requiresPaymentGateway: false,
      immediateChargeMinor: 0,
      initialStatus: "INQUIRY_SUBMITTED",
    }
  }

  if (!input.hasPaymentGateway) {
    throw new Error(
      `CheckoutStrategy '${input.mode}' requires an active PaymentProvider`
    )
  }

  if (input.mode === "deposit_reservation") {
    const bps = input.depositBps ?? 3000
    if (!Number.isSafeInteger(bps) || bps <= 0 || bps > 10_000) {
      throw new RangeError(`Invalid depositBps: ${String(bps)}`)
    }

    return {
      mode: "deposit_reservation",
      requiresPaymentGateway: true,
      immediateChargeMinor: divRoundHalfAwayFromZero(
        input.totalMinor * bps,
        10_000
      ),
      initialStatus: "DEPOSIT_PENDING",
    }
  }

  return {
    mode: "direct_checkout",
    requiresPaymentGateway: true,
    immediateChargeMinor: input.totalMinor,
    initialStatus: "PAYMENT_PENDING",
  }
}
