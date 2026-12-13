import { passkey } from "@better-auth/passkey"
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
      "http://localhost:3003",
    ],
    user: {
      additionalFields: {
        role: {
          type: "string",
          required: false,
          defaultValue: "user",
        },
      },
    },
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
      magicLink({
        sendMagicLink: async ({ email, url }) => {
          if (pendingInviteCapture) {
            pendingInviteCapture({ email, url })

            return
          }
          const resendKey = process.env.RESEND_API_KEY?.trim()
          if (!resendKey) return
          const from =
            process.env.EMAIL_FROM?.trim() ||
            process.env.SMTP_FROM?.trim() ||
            "geopodatki.si <podpora@geopodatki.si>"
          await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${resendKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              from,
              to: [email],
              subject: "Prijava v nadzorno ploščo geopodatki.si",
              html: `<p>Za enoklikno prijavo v nadzorno ploščo kliknite spodnjo povezavo:</p><p><a href="${url}">${url}</a></p>`,
            }),
          })
        },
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
    process.env.DATABASE_URL_APP ??
    process.env.DATABASE_URL_CONTROL_PLANE ??
    process.env.DATABASE_URL

  const secret = process.env.BETTER_AUTH_SECRET ?? ""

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
