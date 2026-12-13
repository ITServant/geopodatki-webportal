export type PaymentMode = "live" | "test"

export class SandboxKeyMismatchError extends Error {
  readonly code = "SANDBOX_KEY_MISMATCH"
  constructor(message: string) {
    super(message)
    this.name = "SandboxKeyMismatchError"
  }
}

export function getPaymentMode(): PaymentMode {
  const raw = process.env.PAYMENT_MODE?.trim().toLowerCase()
  if (raw === "test") return "test"

  return "live"
}

/**
 * Fail-closed guard (ADR-0013 §C):
 * - When PAYMENT_MODE=test, never allow a live Stripe key (sk_live_*).
 * - When PAYMENT_MODE=live in production, never allow a test Stripe key (sk_test_*).
 */
export function assertStripeKeyMatchesPaymentMode(
  stripeSecret: string | undefined | null
): { paymentMode: PaymentMode; isTestMode: boolean } {
  const paymentMode = getPaymentMode()
  const key = stripeSecret?.trim() ?? ""

  if (
    paymentMode === "test" &&
    (key.startsWith("sk_live_") || key.startsWith("rk_live_"))
  ) {
    throw new SandboxKeyMismatchError(
      "PAYMENT_MODE=test ne dovoljuje produkcijskega ključa Stripe (sk_live_)."
    )
  }

  if (
    paymentMode === "live" &&
    process.env.NODE_ENV === "production" &&
    (key.startsWith("sk_test_") || key.startsWith("rk_test_"))
  ) {
    throw new SandboxKeyMismatchError(
      "PAYMENT_MODE=live v produkciji ne dovoljuje testnega ključa Stripe (sk_test_)."
    )
  }

  return {
    paymentMode,
    isTestMode: paymentMode === "test",
  }
}
