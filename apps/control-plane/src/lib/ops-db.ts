import type { OpsSqlExecutor, PinnedOpsSqlExecutor } from "@itservant/mod-ops"
import { getAppDb } from "@repo/db"

interface DrizzlePoolClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
  release?: () => void
}

interface DrizzleSessionClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
  connect?: () => Promise<DrizzlePoolClient>
}

function wrapSessionClient(client: DrizzleSessionClient): PinnedOpsSqlExecutor {
  return {
    query: async <T = Record<string, unknown>>(
      text: string,
      params?: unknown[]
    ) => {
      const res = await client.query(text, params)

      return { rows: res.rows as T[] }
    },
    withConnection: async <R>(
      fn: (pinnedSql: OpsSqlExecutor) => Promise<R>
    ) => {
      if (!client.connect) {
        return fn({
          query: async <T = Record<string, unknown>>(
            text: string,
            params?: unknown[]
          ) => {
            const res = await client.query(text, params)

            return { rows: res.rows as T[] }
          },
        })
      }

      const leased = await client.connect()
      try {
        return await fn({
          query: async <T = Record<string, unknown>>(
            text: string,
            params?: unknown[]
          ) => {
            const res = await leased.query(text, params)

            return { rows: res.rows as T[] }
          },
        })
      } finally {
        leased.release?.()
      }
    },
  }
}

export function getOpsSqlExecutor(): PinnedOpsSqlExecutor | null {
  const conn = process.env.DATABASE_URL_APP?.trim()
  if (!conn) return null

  const db = getAppDb(conn) as unknown as {
    $client?: DrizzleSessionClient
    session?: { client?: DrizzleSessionClient }
  }
  const client = db.$client ?? db.session?.client
  if (!client) return null

  return wrapSessionClient(client)
}

export function getGeoSqlExecutor(): PinnedOpsSqlExecutor | null {
  const conn = process.env.DATABASE_URL_GEO?.trim()
  if (!conn) return null

  const db = getAppDb(conn) as unknown as {
    $client?: DrizzleSessionClient
    session?: { client?: DrizzleSessionClient }
  }
  const client = db.$client ?? db.session?.client
  if (!client) return null

  return wrapSessionClient(client)
}
