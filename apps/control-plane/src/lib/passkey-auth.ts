import { passkey } from "@better-auth/passkey"
import {
  renderEmailTemplate,
  resolveResendSenderAddress,
} from "@itservant/mod-ops"
import { getAppDb } from "@repo/db"
import { betterAuth, type BetterAuthPlugin } from "better-auth"
import { magicLink } from "better-auth/plugins"

let pendingInviteCapture:
  | ((payload: { email: string; url: string }) => void)
  | null = null

export function setPendingInviteCapture(
  fn: ((payload: { email: string; url: string }) => void) | null
): void {
  pendingInviteCapture = fn
}

function parseEnvOriginList(raw: string | undefined): string[] {
  if (!raw) return []

  return raw
    .split(",")
    .map((s) => s.trim().replace(/\/$/, ""))
    .filter(Boolean)
}

export interface ControlPlaneAuthConfig {
  baseURL: string
  rpID: string
  trustedOrigins: string[]
  advanced: {
    useSecureCookies: boolean
    cookiePrefix: "gp-admin"
    defaultCookieAttributes: {
      httpOnly: true
      sameSite: "lax"
      secure: boolean
      path: "/"
    }
  }
}

export function resolveControlPlaneAuthConfig(
  env: Record<string, string | undefined>,
  isProd: boolean
): ControlPlaneAuthConfig {
  const baseURL = (
    env.CONTROL_PLANE_URL ??
    env.ADMIN_BETTER_AUTH_URL ??
    env.BETTER_AUTH_URL ??
    (isProd ? "https://admin.geopodatki.si" : "http://localhost:3003")
  ).replace(/\/$/, "")

  const extraOrigins = parseEnvOriginList(env.CONTROL_PLANE_TRUSTED_ORIGINS)
  const trustedOrigins = Array.from(
    new Set(
      isProd
        ? [baseURL, "https://admin.geopodatki.si", ...extraOrigins]
        : [
            baseURL,
            "https://admin.geopodatki.si",
            "http://localhost:3003",
            ...extraOrigins,
          ]
    )
  )

  const allowLocalControlPlane = env.ALLOW_LOCAL_CONTROL_PLANE === "1"

  if (isProd && !allowLocalControlPlane) {
    if (!baseURL.startsWith("https://admin.geopodatki.si")) {
      throw new Error(
        `FATAL: Control Plane baseURL in production must start with https://admin.geopodatki.si (got "${baseURL}")`
      )
    }
    if (
      trustedOrigins.some(
        (origin) =>
          origin.includes("localhost:3003") ||
          origin.startsWith("http://localhost")
      )
    ) {
      throw new Error(
        "FATAL: http://localhost:3003 is forbidden in production trustedOrigins"
      )
    }
  } else if (isProd && allowLocalControlPlane) {
    const isLocalOrigin = (o: string) =>
      o.startsWith("https://admin.geopodatki.si") ||
      o.startsWith("http://127.0.0.1") ||
      o.startsWith("http://localhost")
    if (!isLocalOrigin(baseURL)) {
      throw new Error(
        `FATAL: Control Plane baseURL with ALLOW_LOCAL_CONTROL_PLANE=1 must be https://admin.geopodatki.si or http://127.0.0.1 / http://localhost (got "${baseURL}")`
      )
    }
  }

  let rpID: string
  try {
    const parsedUrl = new URL(baseURL)
    rpID = parsedUrl.hostname
  } catch {
    rpID =
      isProd && !allowLocalControlPlane ? "admin.geopodatki.si" : "localhost"
  }

  const useSecureCookies = isProd && baseURL.startsWith("https://")

  return {
    baseURL,
    rpID,
    trustedOrigins,
    advanced: {
      useSecureCookies,
      cookiePrefix: "gp-admin",
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: "lax",
        secure: useSecureCookies,
        path: "/",
      },
    },
  }
}

function createAuthInstance(
  dbClient: unknown,
  secret: string,
  config: ControlPlaneAuthConfig
) {
  const { baseURL, rpID, trustedOrigins, advanced } = config

  return betterAuth({
    database: dbClient as Parameters<typeof betterAuth>[0]["database"],
    secret,
    baseURL,
    trustedOrigins,
    user: {
      additionalFields: {
        role: {
          type: "string",
          required: false,
          defaultValue: "user",
        },
      },
    },
    databaseHooks: {
      session: {
        create: {
          after: async (session) => {
            const pgClient = dbClient as {
              query?: (
                sql: string,
                params?: unknown[]
              ) => Promise<{ rows: { value?: string }[] }>
            }
            if (typeof pgClient?.query !== "function") return
            try {
              const userRes = await pgClient.query(
                `SELECT email, role FROM "user" WHERE id = $1 LIMIT 1`,
                [session.userId]
              )
              const uRow = userRes.rows[0] as
                | undefined
                | { email?: string; role?: string }
              if (!uRow?.email) return
              const verRes = await pgClient.query(
                `SELECT value FROM "verification"
                 WHERE value LIKE $1
                 ORDER BY "createdAt" DESC
                 LIMIT 1`,
                [`%${uRow.email.toLowerCase()}%`]
              )
              const rawVal = verRes.rows[0]?.value
              if (!rawVal) return
              const parsed = JSON.parse(rawVal) as { pending_role?: string }
              if (
                parsed.pending_role &&
                ["admin", "user", "b2b"].includes(parsed.pending_role) &&
                uRow.role !== parsed.pending_role
              ) {
                await pgClient.query(
                  `UPDATE "user" SET role = $2, "updatedAt" = now() WHERE id = $1`,
                  [session.userId, parsed.pending_role]
                )
              }
            } catch {
              // Non-fatal: role promotion best-effort
            }
          },
        },
      },
    },
    emailAndPassword: {
      enabled: process.env.NODE_ENV !== "production",
      disableSignUp: process.env.ADMIN_ALLOW_SIGNUP !== "true",
    },
    plugins: [
      passkey({
        rpID,
        rpName: "geopodatki Admin",
        origin: baseURL,
      }) as unknown as BetterAuthPlugin,
      magicLink({
        sendMagicLink: async ({ email, url }) => {
          if (pendingInviteCapture) {
            pendingInviteCapture({ email, url })

            return
          }
          const resendKey = process.env.RESEND_API_KEY?.trim()
          if (!resendKey) return
          const from = resolveResendSenderAddress()
          const rendered = renderEmailTemplate({
            template: "auth_admin_magic_link",
            magicLinkUrl: url,
          })
          const res = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${resendKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              from,
              to: [email],
              subject: rendered.subject,
              html: rendered.html,
              text: rendered.text,
            }),
          })
          if (!res.ok) {
            let errText = ""
            try {
              errText = await res.text()
            } catch {
              // Ignore body read error
            }
            console.error(
              "[passkey-auth] Resend magic-link non-2xx response:",
              {
                status: res.status,
                body: errText.slice(0, 300),
              }
            )
          }
        },
      }) as unknown as BetterAuthPlugin,
    ],
    advanced,
  })
}

let cachedAuth: ReturnType<typeof createAuthInstance> | null = null

export function getControlPlaneAuth() {
  if (cachedAuth) return cachedAuth

  const isProd = process.env.NODE_ENV === "production"
  const config = resolveControlPlaneAuthConfig(process.env, isProd)

  const dbUrl =
    process.env.DATABASE_URL_APP ??
    process.env.DATABASE_URL_CONTROL_PLANE ??
    process.env.DATABASE_URL

  const secret = isProd
    ? (process.env.ADMIN_BETTER_AUTH_SECRET?.trim() ?? "")
    : process.env.ADMIN_BETTER_AUTH_SECRET?.trim() ||
      process.env.BETTER_AUTH_SECRET?.trim() ||
      ""

  if (!dbUrl || !secret) {
    return null
  }

  const db = getAppDb(dbUrl) as unknown as { $client?: unknown }
  if (!db.$client) {
    return null
  }

  cachedAuth = createAuthInstance(db.$client, secret, config)

  return cachedAuth
}
