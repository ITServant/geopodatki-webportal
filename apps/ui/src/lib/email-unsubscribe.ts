import {
  recordEmailSuppression,
  signUnsubscribeToken,
  UNSUBSCRIBE_REASON_GZ1C,
  UNSUBSCRIBE_SCOPE_GZ1C,
  verifyUnsubscribeToken,
  type MinimalPgQueryClient,
  type UnsubscribeTokenPayload,
} from "@itservant/mod-ops"
import { getAppDb, sql } from "@repo/db"

export {
  signUnsubscribeToken,
  UNSUBSCRIBE_REASON_GZ1C,
  UNSUBSCRIBE_SCOPE_GZ1C,
  verifyUnsubscribeToken,
  type UnsubscribeTokenPayload,
}

export function resolvePublicSiteUrl(): string {
  const fromEnv =
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    process.env.APP_URL?.trim() ||
    process.env.BETTER_AUTH_URL?.trim()

  return (fromEnv || "https://geopodatki.si").replace(/\/+$/, "")
}

export async function suppressUnsubscribedEmail(
  dbUrl: string,
  email: string
): Promise<boolean> {
  const db = getAppDb(dbUrl)
  const client: MinimalPgQueryClient = {
    query: async (text: string, params?: unknown[]) => {
      const result = await db.execute(
        params && params.length > 0
          ? sql.raw(
              text.replaceAll(/\$(\d+)/g, (_m, idx) => {
                const value = params[Number(idx) - 1]
                if (value === null || value === undefined) return "NULL"

                return `'${String(value).replaceAll("'", "''")}'`
              })
            )
          : sql.raw(text)
      )

      return { rows: result?.rows ?? [] }
    },
  }

  try {
    await recordEmailSuppression(
      client,
      email,
      UNSUBSCRIBE_REASON_GZ1C,
      "one_click_unsubscribe"
    )

    return true
  } catch {
    return false
  }
}
