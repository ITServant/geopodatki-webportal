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

const CIRCUIT_BREAKER_BACKOFF_MS = 30_000
let geoDbDownUntil = 0

function isConnectivityError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err)

  return /ECONNREFUSED|ETIMEDOUT|ENOTFOUND|timeout|Connection terminated|connect/i.test(
    msg
  )
}

export function getGeoPool(): GeoQueryClient | null {
  if (Date.now() < geoDbDownUntil) {
    return null
  }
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
      try {
        const res = await client.query(text, params)

        return { rows: res.rows as T[] }
      } catch (err) {
        if (isConnectivityError(err)) {
          geoDbDownUntil = Date.now() + CIRCUIT_BREAKER_BACKOFF_MS
        }
        throw err
      }
    },
  }
}
