import type { AccountingSqlExecutor } from "../db/schema.js"

export const MINIMAX_ADVISORY_LOCK_KEY = 884_201
const DEFAULT_MINIMAX_AUTH_URL = "https://moj.minimax.si/SI/AUT/oauth20/token"
const DEFAULT_MINIMAX_API_BASE_URL = "https://moj.minimax.si/SI/API/api"

/**
 * Normalizes `MINIMAX_API_BASE_URL` so REST paths always target `/api/orgs/{orgId}/...`
 * whether or not the configured URL ends with `/api` (avoiding missing `/api` or `/api/api`).
 */
export function normalizeMinimaxApiBaseUrl(rawUrl?: string): string {
  let base = rawUrl?.trim() || DEFAULT_MINIMAX_API_BASE_URL
  while (base.endsWith("/")) {
    base = base.slice(0, -1)
  }
  if (/\/api$/.test(base)) {
    return base
  }

  return `${base}/api`
}

export interface MinimaxLiveConfig {
  enabled: boolean
  paymentMode: "test" | "live"
  minimaxEnv: "test" | "live"
  draftOnly: boolean
  baseUrl: string
  authUrl: string
  clientId: string
  clientSecret: string
  username: string
  password: string
  orgId: string
  reportTemplateIdIr: string
  reportTemplateIdUp: string
  reportTemplateIdDp: string
  numberingIdFiscal: string
  numberingIdSepa: string
  numberingIdCreditFiscal: string
  numberingIdCreditSepa: string
  businessPremiseId: string
  cashRegisterId: string
  employeeId: string
}

export function assertMinimaxLiveConfig(
  env: Record<string, string | undefined> = (
    globalThis as { process?: { env?: Record<string, string | undefined> } }
  ).process?.env ?? {}
): MinimaxLiveConfig {
  const paymentMode =
    env.PAYMENT_MODE?.trim().toLowerCase() === "live" ? "live" : "test"
  const rawMinimaxEnv = env.MINIMAX_ENV?.trim().toLowerCase()
  const minimaxEnv: "test" | "live" =
    rawMinimaxEnv === "live"
      ? "live"
      : rawMinimaxEnv === "test"
        ? "test"
        : paymentMode
  const draftOnly = env.MINIMAX_DRAFT_ONLY?.trim().toLowerCase() === "true"
  const enabled = env.MINIMAX_ENABLED?.trim().toLowerCase() === "true"

  const cfg: MinimaxLiveConfig = {
    enabled,
    paymentMode,
    minimaxEnv,
    draftOnly,
    baseUrl: normalizeMinimaxApiBaseUrl(env.MINIMAX_API_BASE_URL),
    authUrl:
      env.MINIMAX_TOKEN_URL?.trim() ||
      env.MINIMAX_AUTH_URL?.trim() ||
      DEFAULT_MINIMAX_AUTH_URL,
    clientId: env.MINIMAX_CLIENT_ID?.trim() || "",
    clientSecret: env.MINIMAX_CLIENT_SECRET?.trim() || "",
    username: env.MINIMAX_USERNAME?.trim() || "",
    password: env.MINIMAX_PASSWORD?.trim() || "",
    orgId:
      env.MINIMAX_ORG_ID?.trim() || env.MINIMAX_ORGANISATION_ID?.trim() || "",
    reportTemplateIdIr: env.MINIMAX_REPORT_TEMPLATE_ID_IR?.trim() || "",
    reportTemplateIdUp: env.MINIMAX_REPORT_TEMPLATE_ID_UP?.trim() || "",
    reportTemplateIdDp: env.MINIMAX_REPORT_TEMPLATE_ID_DP?.trim() || "",
    numberingIdFiscal: env.MINIMAX_NUMBERING_ID_FISCAL?.trim() || "",
    numberingIdSepa: env.MINIMAX_NUMBERING_ID_SEPA?.trim() || "",
    numberingIdCreditFiscal:
      env.MINIMAX_NUMBERING_ID_CREDIT_FISCAL?.trim() || "",
    numberingIdCreditSepa: env.MINIMAX_NUMBERING_ID_CREDIT_SEPA?.trim() || "",
    businessPremiseId: env.MINIMAX_BUSINESS_PREMISE_ID?.trim() || "",
    cashRegisterId: env.MINIMAX_CASH_REGISTER_ID?.trim() || "",
    employeeId: env.MINIMAX_EMPLOYEE_ID?.trim() || "",
  }

  const reportTemplateIdFields: (keyof MinimaxLiveConfig)[] = [
    "reportTemplateIdIr",
    "reportTemplateIdUp",
    "reportTemplateIdDp",
  ]
  const invalidTemplateIds = reportTemplateIdFields.filter((k) => {
    const value = String(Reflect.get(cfg, k) ?? "").trim()

    return value.length > 0 && !/^[1-9]\d*$/.test(value)
  })
  if (invalidTemplateIds.length > 0) {
    throw new Error(
      `Invalid Minimax report template IDs (must be positive integers): ${invalidTemplateIds.join(", ")}`
    )
  }

  if (paymentMode === "live") {
    if (!enabled) {
      throw new Error(
        "Fail-closed [F1]: PAYMENT_MODE=live requires MINIMAX_ENABLED=true"
      )
    }
    const requiredFields: (keyof MinimaxLiveConfig)[] = [
      "clientId",
      "clientSecret",
      "orgId",
      "numberingIdFiscal",
      "numberingIdSepa",
      "numberingIdCreditFiscal",
      "numberingIdCreditSepa",
      "employeeId",
    ]
    const missing = requiredFields.filter((k) => !Reflect.get(cfg, k))
    if (missing.length > 0) {
      throw new Error(
        `Fail-closed [F1]: PAYMENT_MODE=live missing Minimax fiscal config: ${missing.join(", ")}`
      )
    }
    const numericIdFields: (keyof MinimaxLiveConfig)[] = [
      "orgId",
      "employeeId",
      "numberingIdFiscal",
      "numberingIdSepa",
      "numberingIdCreditFiscal",
      "numberingIdCreditSepa",
    ]
    const invalidIds = numericIdFields.filter((k) => {
      const value = String(Reflect.get(cfg, k) ?? "").trim()

      return !/^[1-9]\d*$/.test(value)
    })
    if (invalidIds.length > 0) {
      throw new Error(
        `Fail-closed [F1]: PAYMENT_MODE=live requires positive numeric Minimax IDs: ${invalidIds.join(", ")}`
      )
    }
  }

  return cfg
}

export async function acquireMinimaxTokenSingleFlight(
  sql: AccountingSqlExecutor,
  fetchToken: () => Promise<{ accessToken: string; expiresInSec: number }>
): Promise<{ acquiredLock: boolean; accessToken: string | null }> {
  const lockRes = await sql.query<{ locked: boolean }>(
    `SELECT pg_try_advisory_lock($1) AS locked`,
    [MINIMAX_ADVISORY_LOCK_KEY]
  )
  const acquiredLock = Boolean(lockRes.rows[0]?.locked)
  if (!acquiredLock) {
    return { acquiredLock: false, accessToken: null }
  }

  try {
    const token = await fetchToken()

    return { acquiredLock: true, accessToken: token.accessToken }
  } finally {
    await sql.query(`SELECT pg_advisory_unlock($1)`, [
      MINIMAX_ADVISORY_LOCK_KEY,
    ])
  }
}

export class MinimaxTokenManager {
  private cachedToken: string | null = null
  private expiresAtMs = 0
  private readonly fetchFn: typeof fetch
  private readonly authUrl: string
  private readonly clientId: string
  private readonly clientSecret: string
  private readonly username: string
  private readonly password: string

  constructor(options: {
    authUrl?: string
    clientId: string
    clientSecret: string
    username?: string
    password?: string
    fetchFn?: typeof fetch
  }) {
    this.authUrl = options.authUrl?.trim() || DEFAULT_MINIMAX_AUTH_URL
    this.clientId = options.clientId
    this.clientSecret = options.clientSecret
    this.username = options.username ?? ""
    this.password = options.password ?? ""
    this.fetchFn = options.fetchFn ?? fetch
  }

  async getAccessToken(sql?: AccountingSqlExecutor): Promise<string> {
    if (this.cachedToken && Date.now() < this.expiresAtMs - 60_000) {
      return this.cachedToken
    }

    const performFetch = async () => {
      const body = new URLSearchParams({
        grant_type: this.username ? "password" : "client_credentials",
        client_id: this.clientId,
        client_secret: this.clientSecret,
      })
      if (this.username) {
        body.set("username", this.username)
        body.set("password", this.password)
      }

      const res = await this.fetchFn(this.authUrl, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          accept: "application/json",
        },
        body: body.toString(),
        signal: AbortSignal.timeout(8000),
      })

      if (!res.ok) {
        throw new Error(
          `Minimax OAuth2 token error: HTTP ${String(res.status)}`
        )
      }

      const json = (await res.json()) as {
        access_token?: string
        expires_in?: number
      }
      const accessToken = json.access_token?.trim()
      if (!accessToken) {
        throw new Error("Minimax OAuth2 response missing access_token")
      }
      const expiresInSec =
        typeof json.expires_in === "number" && json.expires_in > 0
          ? json.expires_in
          : 3600

      this.cachedToken = accessToken
      this.expiresAtMs = Date.now() + expiresInSec * 1000

      return { accessToken, expiresInSec }
    }

    if (!sql) {
      const token = await performFetch()

      return token.accessToken
    }

    const res = await acquireMinimaxTokenSingleFlight(sql, performFetch)
    if (res.accessToken) {
      return res.accessToken
    }
    if (this.cachedToken) {
      return this.cachedToken
    }
    const fallback = await performFetch()

    return fallback.accessToken
  }
}
