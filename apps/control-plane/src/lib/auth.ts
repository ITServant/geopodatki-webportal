import { createHash, timingSafeEqual } from "node:crypto"

export function hashTelemetryToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex")
}

export function extractBearerToken(
  authorizationHeader: string | null | undefined
): string | null {
  if (!authorizationHeader) {
    return null
  }

  const trimmed = authorizationHeader.trim()

  if (!trimmed.toLowerCase().startsWith("bearer ")) {
    return null
  }

  const token = trimmed.slice(7).trim()

  return token.length > 0 ? token : null
}

export function verifyBearerToken(
  authorizationHeader: string | null | undefined,
  expectedHashHex: string
): boolean {
  const token = extractBearerToken(authorizationHeader)

  if (!token || !expectedHashHex) {
    return false
  }

  const actualHashHex = hashTelemetryToken(token)
  const actualBuf = Buffer.from(actualHashHex, "utf8")
  const expectedBuf = Buffer.from(expectedHashHex.trim().toLowerCase(), "utf8")

  if (actualBuf.length !== expectedBuf.length) {
    return false
  }

  return timingSafeEqual(actualBuf, expectedBuf)
}
