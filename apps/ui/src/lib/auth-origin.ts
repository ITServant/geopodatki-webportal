const BIND_ALL_HOSTS = new Set(["0.0.0.0", "::", "[::]"])
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"])

function firstHeaderValue(value: string | null | undefined): string | null {
  if (!value) return null
  const first = value.split(",", 1)[0]?.trim()

  return first || null
}

function isForbiddenAuthHost(hostname: string, isProd: boolean): boolean {
  const host = hostname.toLowerCase()
  if (BIND_ALL_HOSTS.has(host)) return true
  if (isProd && LOOPBACK_HOSTS.has(host)) return true

  return false
}

function tryParseValidOrigin(
  raw: string | null | undefined,
  isProd: boolean
): string | null {
  if (!raw) return null
  try {
    const parsed = new URL(raw.trim())
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null
    }
    if (isForbiddenAuthHost(parsed.hostname, isProd)) {
      return null
    }

    return parsed.origin
  } catch {
    return null
  }
}

/**
 * Guard that rejects bind-all (0.0.0.0 / ::) origins everywhere and
 * loopback (localhost / 127.0.0.1) origins when NODE_ENV === "production".
 */
export function assertValidAuthOrigin(
  origin: string,
  nodeEnv: string | undefined = process.env.NODE_ENV
): string {
  const isProd = nodeEnv === "production"
  const parsed = tryParseValidOrigin(origin, isProd)
  if (!parsed) {
    throw new Error(
      `Invalid auth origin "${origin}" for NODE_ENV="${nodeEnv ?? "development"}": 0.0.0.0${isProd ? " and localhost are" : " is"} forbidden.`
    )
  }

  return parsed
}

/**
 * Derive the public origin strictly from configured env vars
 * (BETTER_AUTH_URL, NEXT_PUBLIC_APP_URL, APP_PUBLIC_URL), falling back to
 * x-forwarded-proto + x-forwarded-host. Never returns 0.0.0.0, and never
 * returns localhost in production.
 */
export function resolvePublicAuthOrigin(
  requestHeaders?: Headers | null,
  env: Record<string, string | undefined> = process.env
): string {
  const isProd = env.NODE_ENV === "production"

  const envCandidates = [
    env.BETTER_AUTH_URL,
    env.NEXT_PUBLIC_APP_URL,
    env.APP_PUBLIC_URL,
  ]
  for (const candidate of envCandidates) {
    const valid = tryParseValidOrigin(candidate, isProd)
    if (valid) return valid
  }

  if (requestHeaders) {
    const fwdProto = firstHeaderValue(requestHeaders.get("x-forwarded-proto"))
    const fwdHost = firstHeaderValue(requestHeaders.get("x-forwarded-host"))
    if (fwdHost) {
      const proto =
        fwdProto === "http" || fwdProto === "https"
          ? fwdProto
          : isProd
            ? "https"
            : "http"
      const valid = tryParseValidOrigin(`${proto}://${fwdHost}`, isProd)
      if (valid) return valid
    }

    const host = firstHeaderValue(requestHeaders.get("host"))
    if (host) {
      const proto =
        fwdProto === "http" || fwdProto === "https"
          ? fwdProto
          : isProd
            ? "https"
            : "http"
      const valid = tryParseValidOrigin(`${proto}://${host}`, isProd)
      if (valid) return valid
    }
  }

  if (isProd) {
    throw new Error(
      "Cannot resolve a valid public auth origin in production (0.0.0.0 and localhost are rejected)."
    )
  }

  return "http://localhost:3000"
}

/**
 * Ensure a Better Auth generated magic-link URL uses the resolved public
 * origin instead of an internal bind address like http://0.0.0.0:3000.
 */
export function rewriteMagicLinkOrigin(
  rawUrl: string,
  publicOrigin: string
): string {
  const validOrigin = assertValidAuthOrigin(publicOrigin, process.env.NODE_ENV)
  const parsed = new URL(rawUrl)
  const target = new URL(
    `${parsed.pathname}${parsed.search}${parsed.hash}`,
    validOrigin
  )

  return target.href
}

/**
 * Normalize an auth email address so magic-link lookup always binds to the
 * exact existing public."user" row regardless of casing or surrounding spaces.
 */
export function normalizeAuthEmail(email: string): string {
  return email.trim().toLowerCase()
}
