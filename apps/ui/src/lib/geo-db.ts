import { getAppDb } from "@repo/db"

export interface GeoQueryClient {
  query: <T = Record<string, unknown>>(
    text: string,
    params?: unknown[]
  ) => Promise<{ rows: T[] }>
  connect?: () => Promise<GeoPoolClient>
}

export interface GeoPoolClient extends GeoQueryClient {
  release: () => void
}

interface DrizzleSessionClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
  connect?: () => Promise<{
    query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
    release: () => void
  }>
}

const CIRCUIT_BREAKER_BACKOFF_MS = 30_000

/**
 * Dedicated UI Geo pool statement timeout.
 * Set to 15_000 ms (rather than 8_000 ms) because dokument.pdf and 5-parcel
 * /analiza routes share getGeoPool() and execute multi-layer spatial joins
 * that can legitimately exceed 8 s under load.
 */
export const UI_GEO_STATEMENT_TIMEOUT_MS = 15_000
const UI_GEO_QUERY_TIMEOUT_MS = 16_000
let geoDbDownUntil = 0

export function resetGeoCircuitBreakerForTests(): void {
  geoDbDownUntil = 0
}

export function isGeoConnectivityError(err: unknown): boolean {
  if (err && typeof err === "object" && "code" in err) {
    const code = String((err as { code?: unknown }).code ?? "")
    // SQLSTATE 57014 = query_canceled (e.g. statement_timeout).
    // A single slow query must NOT trip the global 30s connectivity circuit breaker.
    if (code === "57014") {
      return false
    }
  }
  const msg = err instanceof Error ? err.message : String(err)
  if (/canceling statement due to statement timeout/i.test(msg)) {
    return false
  }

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
  const db = getAppDb(connectionString, {
    poolKey: "ui-geo-15s",
    statementTimeoutMs: UI_GEO_STATEMENT_TIMEOUT_MS,
    queryTimeoutMs: UI_GEO_QUERY_TIMEOUT_MS,
  }) as unknown as {
    $client?: DrizzleSessionClient
    session?: { client?: DrizzleSessionClient }
  }
  const client = db.$client ?? db.session?.client
  if (!client) {
    return null
  }

  const result: GeoQueryClient = {
    query: async <T = Record<string, unknown>>(
      text: string,
      params?: unknown[]
    ) => {
      try {
        const res = await client.query(text, params)

        return { rows: res.rows as T[] }
      } catch (err) {
        if (isGeoConnectivityError(err)) {
          geoDbDownUntil = Date.now() + CIRCUIT_BREAKER_BACKOFF_MS
        }
        throw err
      }
    },
  }

  if (typeof client.connect === "function") {
    const connectFn = client.connect.bind(client)
    result.connect = async (): Promise<GeoPoolClient> => {
      try {
        const pooled = await connectFn()

        return {
          query: async <T = Record<string, unknown>>(
            text: string,
            params?: unknown[]
          ) => {
            const res = await pooled.query(text, params)

            return { rows: res.rows as T[] }
          },
          release: () => {
            pooled.release()
          },
        }
      } catch (err) {
        if (isGeoConnectivityError(err)) {
          geoDbDownUntil = Date.now() + CIRCUIT_BREAKER_BACKOFF_MS
        }
        throw err
      }
    }
  }

  return result
}
