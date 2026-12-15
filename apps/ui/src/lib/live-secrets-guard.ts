const KNOWN_DEFAULT_SECRET_FRAGMENTS = [
  "dev-geopodatki",
  "changeme",
  "replace-me",
  "example",
]

/**
 * Fail-fast production secrets check for PAYMENT_MODE=live.
 * Throws immediately on boot if critical auth, webhook, or SEPA secrets are
 * missing, default, or placeholder values (e.g. LT00...).
 */
export function assertLiveProductionSecrets(
  env: Record<string, string | undefined> = process.env
): void {
  const nodeEnv = env.NODE_ENV?.trim().toLowerCase()
  const paymentMode = env.PAYMENT_MODE?.trim().toLowerCase()
  if (nodeEnv !== "production" || paymentMode !== "live") {
    return
  }

  const authSecret = env.BETTER_AUTH_SECRET?.trim()
  if (
    !authSecret ||
    authSecret.length < 32 ||
    KNOWN_DEFAULT_SECRET_FRAGMENTS.some((frag) =>
      authSecret.toLowerCase().includes(frag)
    )
  ) {
    throw new Error(
      "FATAL: BETTER_AUTH_SECRET must be at least 32 characters and non-default in production live mode."
    )
  }

  const stripeWebhookSecret = env.STRIPE_WEBHOOK_SECRET?.trim()
  if (
    !stripeWebhookSecret ||
    !stripeWebhookSecret.startsWith("whsec_") ||
    stripeWebhookSecret.length < 24
  ) {
    throw new Error(
      "FATAL: STRIPE_WEBHOOK_SECRET must be set to a valid whsec_ secret in production live mode."
    )
  }

  const iban = env.SEPA_RECIPIENT_IBAN?.replaceAll(/\s+/g, "").toUpperCase()
  if (!iban || iban.length < 15 || iban.startsWith("LT00")) {
    throw new Error(
      "FATAL: SEPA_RECIPIENT_IBAN must be configured to a real IBAN (not LT00...) in production live mode."
    )
  }
}
