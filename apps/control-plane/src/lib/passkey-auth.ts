import { passkey } from "@better-auth/passkey"
import { getAppDb } from "@repo/db"
import { betterAuth, type BetterAuthPlugin } from "better-auth"

function createAuthInstance(
  dbClient: unknown,
  secret: string,
  baseURL: string,
  rpID: string,
  isProd: boolean
) {
  return betterAuth({
    database: dbClient as Parameters<typeof betterAuth>[0]["database"],
    secret,
    baseURL,
    trustedOrigins: [
      baseURL,
      "https://admin.geopodatki.si",
      ...(isProd ? [] : ["http://localhost:3003"]),
    ],
    emailAndPassword: {
      enabled: true,
      disableSignUp: process.env.ADMIN_ALLOW_SIGNUP !== "true",
    },
    plugins: [
      passkey({
        rpID,
        rpName: "geopodatki Admin",
        origin: baseURL,
      }) as unknown as BetterAuthPlugin,
    ],
    advanced: {
      useSecureCookies: isProd,
    },
  })
}

let cachedAuth: ReturnType<typeof createAuthInstance> | null = null

export function getControlPlaneAuth() {
  if (cachedAuth) return cachedAuth

  const isProd = process.env.NODE_ENV === "production"
  const baseURL = (
    process.env.BETTER_AUTH_URL ??
    process.env.CONTROL_PLANE_URL ??
    (isProd ? "https://admin.geopodatki.si" : "http://localhost:3003")
  ).replace(/\/$/, "")

  let rpID: string
  try {
    const parsedUrl = new URL(baseURL)
    rpID = parsedUrl.hostname
  } catch {
    rpID = isProd ? "admin.geopodatki.si" : "localhost"
  }

  const dbUrl =
    process.env.DATABASE_URL_CONTROL_PLANE ??
    process.env.DATABASE_URL ??
    process.env.DATABASE_URL_APP

  const secret =
    process.env.BETTER_AUTH_SECRET ??
    (isProd ? undefined : "dev-control-plane-better-auth-secret-32chars")

  if (!dbUrl || !secret) {
    return null
  }

  const db = getAppDb(dbUrl) as unknown as { $client?: unknown }
  if (!db.$client) {
    return null
  }

  cachedAuth = createAuthInstance(db.$client, secret, baseURL, rpID, isProd)

  return cachedAuth
}
