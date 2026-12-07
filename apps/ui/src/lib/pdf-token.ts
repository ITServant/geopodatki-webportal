import { createHmac, timingSafeEqual } from "node:crypto"

function getSigningSecret(): string {
  return (
    process.env.PROMO_SIGNING_SECRET?.trim() ||
    process.env.BETTER_AUTH_SECRET?.trim() ||
    "dev-geopodatki-pdf-token-secret"
  )
}

export function signSummaryPdfToken(
  koId: number,
  parcelNumber: string,
  ttlSeconds = 1800
): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds
  const payload = `${String(koId)}:${parcelNumber}:${String(exp)}`
  const sig = createHmac("sha256", getSigningSecret())
    .update(payload)
    .digest("hex")
    .slice(0, 32)

  return `${String(exp)}.${sig}`
}

export function verifySummaryPdfToken(
  token: string | null | undefined,
  koId: number,
  parcelNumber: string
): boolean {
  if (!token) return false
  const parts = token.split(".")
  if (parts.length !== 2) return false
  const [expRaw, sig] = parts
  const exp = Number(expRaw)
  if (!Number.isSafeInteger(exp) || exp < Math.floor(Date.now() / 1000)) {
    return false
  }
  const payload = `${String(koId)}:${parcelNumber}:${String(exp)}`
  const expected = createHmac("sha256", getSigningSecret())
    .update(payload)
    .digest("hex")
    .slice(0, 32)
  if (!sig || sig.length !== expected.length) return false

  return timingSafeEqual(Buffer.from(sig), Buffer.from(expected))
}
