import { getAppDb } from "@repo/db"

export interface GeoQueryClient {
  query: <T = Record<string, unknown>>(
    text: string,
    params?: unknown[]
  ) => Promise<{ rows: T[] }>
}

interface DrizzleSessionClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

export function getGeoPool(): GeoQueryClient | null {
  const connectionString = process.env.DATABASE_URL_GEO?.trim()
  if (!connectionString) {
    return null
  }
  const db = getAppDb(connectionString) as unknown as {
    $client?: DrizzleSessionClient
    session?: { client?: DrizzleSessionClient }
  }
  const client = db.$client ?? db.session?.client
  if (!client) {
    return null
  }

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
