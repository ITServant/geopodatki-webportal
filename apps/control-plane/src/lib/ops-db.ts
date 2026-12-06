import type { OpsSqlExecutor } from "@itservant/mod-ops"
import { getAppDb } from "@repo/db"

interface DrizzleSessionClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

export function getOpsSqlExecutor(): OpsSqlExecutor | null {
  const conn = process.env.DATABASE_URL_APP?.trim()
  if (!conn) return null

  const db = getAppDb(conn) as unknown as {
    $client?: DrizzleSessionClient
    session?: { client?: DrizzleSessionClient }
  }
  const client = db.$client ?? db.session?.client
  if (!client) return null

  return {
    query: async <T = Record<string, unknown>>(
      text: string,
      params?: unknown[]
    ) => {
      const res = await client.query(text, params)

      return { rows: res.rows as T[] }
    },
  }
}
