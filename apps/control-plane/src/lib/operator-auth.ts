import {
  createHash,
  createPublicKey,
  timingSafeEqual,
  verify,
} from "node:crypto"

import { getOpsSqlExecutor } from "./ops-db"
import { getControlPlaneAuth } from "./passkey-auth"

export interface OperatorAuthResult {
  authorized: boolean
  status: 200 | 401 | 403
  reason?: string
  actor?: string
}

interface JwkKey {
  kid?: string
  kty: string
  n?: string
  e?: string
  alg?: string
}

let cachedCerts: null | {
  url: string
  keys: JwkKey[]
  expiresAt: number
} = null

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex")
}

function timingSafeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(sha256Hex(a), "utf8")
  const bufB = Buffer.from(sha256Hex(b), "utf8")

  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB)
}

async function fetchJwks(
  teamDomain: string,
  fetchFn: typeof fetch
): Promise<JwkKey[]> {
  const cleanDomain = teamDomain.replace(/^https?:\/\//, "").replace(/\/$/, "")
  const url = `https://${cleanDomain}/cdn-cgi/access/certs`

  if (
    cachedCerts &&
    cachedCerts.url === url &&
    Date.now() < cachedCerts.expiresAt
  ) {
    return cachedCerts.keys
  }

  const res = await fetchFn(url, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(4000),
  })

  if (!res.ok) {
    throw new Error(`CF Access JWKS fetch failed with HTTP ${res.status}`)
  }

  const data = (await res.json()) as { keys?: JwkKey[] }
  const keys = data.keys ?? []

  cachedCerts = {
    url,
    keys,
    expiresAt: Date.now() + 5 * 60 * 1000,
  }

  return keys
}

async function verifyCfAccessJwt(
  jwtToken: string,
  teamDomain: string,
  expectedAud: string,
  fetchFn: typeof fetch
): Promise<{ valid: boolean; email?: string; reason?: string }> {
  const parts = jwtToken.split(".")

  if (parts.length !== 3) {
    return { valid: false, reason: "Malformed CF Access JWT" }
  }

  const [headerB64, payloadB64, sigB64] = parts as [string, string, string]

  try {
    // eslint-disable-next-line unicorn/prefer-uint8array-base64 -- Buffer base64url matches TS lib target
    const headerBuf = Buffer.from(headerB64, "base64url")
    const header = JSON.parse(headerBuf.toString("utf8")) as {
      kid?: string
      alg?: string
    }
    // eslint-disable-next-line unicorn/prefer-uint8array-base64 -- Buffer base64url matches TS lib target
    const payloadBuf = Buffer.from(payloadB64, "base64url")
    const payload = JSON.parse(payloadBuf.toString("utf8")) as {
      aud?: string | string[]
      iss?: string
      exp?: number
      email?: string
    }

    const cleanDomain = teamDomain
      .replace(/^https?:\/\//, "")
      .replace(/\/$/, "")
    const expectedIss = `https://${cleanDomain}`

    if (payload.iss !== expectedIss) {
      return { valid: false, reason: "CF Access issuer mismatch" }
    }

    const audList = Array.isArray(payload.aud)
      ? payload.aud
      : payload.aud
        ? [payload.aud]
        : []

    if (!audList.includes(expectedAud)) {
      return { valid: false, reason: "CF Access audience mismatch" }
    }

    if (typeof payload.exp !== "number" || payload.exp * 1000 <= Date.now()) {
      return { valid: false, reason: "CF Access JWT expired" }
    }

    const keys = await fetchJwks(teamDomain, fetchFn)
    const jwk = keys.find((k) => !header.kid || k.kid === header.kid)

    if (!jwk) {
      return { valid: false, reason: "Matching CF Access JWK not found" }
    }

    const publicKey = createPublicKey({
      key: jwk as unknown as Record<string, unknown>,
      format: "jwk",
    })
    // eslint-disable-next-line unicorn/prefer-uint8array-base64 -- Buffer base64url matches TS lib target
    const sigBuffer = Buffer.from(sigB64, "base64url")
    const verified = verify(
      "RSA-SHA256",
      Buffer.from(`${headerB64}.${payloadB64}`, "utf8"),
      publicKey,
      sigBuffer
    )

    return verified
      ? { valid: true, email: payload.email }
      : { valid: false, reason: "Invalid CF Access JWT signature" }
  } catch (error) {
    return {
      valid: false,
      reason:
        error instanceof Error ? error.message : "CF Access verification error",
    }
  }
}

export async function authorizeControlPlaneOperator(
  headerSource: Pick<Headers, "get">,
  options?: {
    nodeEnv?: string
    operatorToken?: string
    cfTeamDomain?: string
    cfAud?: string
    fetchFn?: typeof fetch
  }
): Promise<OperatorAuthResult> {
  const nodeEnv = options?.nodeEnv ?? process.env.NODE_ENV ?? "development"
  const expectedOperatorToken =
    options?.operatorToken ?? process.env.CONTROL_PLANE_OPERATOR_TOKEN
  const cfTeamDomain =
    options?.cfTeamDomain ?? process.env.CF_ACCESS_TEAM_DOMAIN
  const cfAud = options?.cfAud ?? process.env.CF_ACCESS_AUD
  const fetchFn = options?.fetchFn ?? fetch

  const isProduction = nodeEnv === "production"
  const authHeader = headerSource.get("authorization") ?? ""
  const bearerToken = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : ""

  if (!isProduction && expectedOperatorToken && bearerToken) {
    if (expectedOperatorToken.length < 32) {
      return {
        authorized: false,
        status: 401,
        reason: "CONTROL_PLANE_OPERATOR_TOKEN must be at least 32 characters",
      }
    }

    if (timingSafeMatch(bearerToken, expectedOperatorToken)) {
      console.warn(
        "[control-plane] CONTROL_PLANE_OPERATOR_TOKEN used in non-production environment."
      )

      return { authorized: true, status: 200, actor: "operator-token" }
    }

    return {
      authorized: false,
      status: 401,
      reason: "Invalid operator bearer token",
    }
  }

  const cfJwt = headerSource.get("cf-access-jwt-assertion")
  let verifiedCfEmail: string | null = null

  if (isProduction) {
    if (!cfJwt || !cfTeamDomain || !cfAud) {
      return {
        authorized: false,
        status: cfJwt ? 403 : 401,
        reason: "CF Access assertion is required in production",
      }
    }
    const cfCheck = await verifyCfAccessJwt(cfJwt, cfTeamDomain, cfAud, fetchFn)
    if (!cfCheck.valid) {
      return {
        authorized: false,
        status: 403,
        reason: cfCheck.reason ?? "CF Access assertion rejected",
      }
    }
    verifiedCfEmail = cfCheck.email?.toLowerCase() ?? null
  } else if (cfJwt && cfTeamDomain && cfAud) {
    const cfCheck = await verifyCfAccessJwt(cfJwt, cfTeamDomain, cfAud, fetchFn)

    if (cfCheck.valid) {
      return {
        authorized: true,
        status: 200,
        actor: cfCheck.email ?? "cf-access",
      }
    }

    return {
      authorized: false,
      status: 403,
      reason: cfCheck.reason ?? "CF Access assertion rejected",
    }
  }

  const cookieHeader = headerSource.get("cookie")
  if (cookieHeader) {
    const auth = getControlPlaneAuth()
    if (auth) {
      try {
        const session = await auth.api.getSession({
          headers: new Headers({ cookie: cookieHeader }),
        })
        const email = session?.user?.email?.toLowerCase()
        const userId = session?.user?.id
        if (session?.user && email && userId) {
          if (verifiedCfEmail && verifiedCfEmail !== email) {
            return {
              authorized: false,
              status: 403,
              reason: "CF Access email does not match session email",
            }
          }

          let role =
            (session.user as { role?: string | null }).role?.toLowerCase() ??
            null
          const sql = getOpsSqlExecutor()
          if (sql) {
            try {
              const userRes = await sql.query<{ role: string | null }>(
                `SELECT role FROM "user" WHERE id = $1 LIMIT 1`,
                [userId]
              )
              role = userRes.rows[0]?.role?.toLowerCase() ?? role
            } catch {
              // Fall back to session role if DB role column query fails
            }
          }

          if (role === "admin") {
            return {
              authorized: true,
              status: 200,
              actor: email,
            }
          }

          return {
            authorized: false,
            status: 403,
            reason:
              "Dostop je dovoljen samo uporabnikom z vlogo Administrator.",
          }
        }
      } catch {
        // Fall through to fail-closed check
      }
    }
  }

  // D5: In production, CF Access alone is NOT sufficient — a matching
  // Passkey-authenticated Better Auth gp-admin session with role='admin'
  // is also required. Always fall through to fail-closed 401 below.

  // Fail closed in production or whenever auth is explicitly configured
  if (
    nodeEnv === "production" ||
    Boolean(expectedOperatorToken) ||
    Boolean(cfTeamDomain && cfAud) ||
    Boolean(process.env.BETTER_AUTH_SECRET)
  ) {
    return {
      authorized: false,
      status: 401,
      reason: "Operator authentication required",
    }
  }

  return { authorized: true, status: 200, actor: "local-dev" }
}
