import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres"
import { Pool } from "pg"

import * as schema from "./schema/index.js"

export type AppDatabase = NodePgDatabase<typeof schema>

const pools = new Map<string, { pool: Pool; db: AppDatabase }>()

export interface AppDbPoolOptions {
  /** PostgreSQL server-side statement_timeout in ms. */
  statementTimeoutMs?: number
  /** pg client-side query_timeout in ms (defaults to 10_000). */
  queryTimeoutMs?: number
  /** Optional suffix to isolate a dedicated pool from the default cached pool. */
  poolKey?: string
}

/**
 * Create or reuse a PostgreSQL pool bound strictly to the App Plane schemas
 * (`core,ops,commerce`). Never touches Strapi's `public` schema.
 */
export function getAppDb(
  connectionString: string,
  options?: AppDbPoolOptions
): AppDatabase {
  if (!connectionString) {
    throw new Error("DATABASE_URL_APP connection string is required.")
  }

  const cacheKey = options?.poolKey
    ? `${connectionString}::${options.poolKey}`
    : connectionString
  const existing = pools.get(cacheKey)
  if (existing) {
    return existing.db
  }

  const pool = new Pool({
    connectionString,
    connectionTimeoutMillis: 5000,
    query_timeout: options?.queryTimeoutMs ?? 10_000,
    ...(options?.statementTimeoutMs && {
      statement_timeout: options.statementTimeoutMs,
    }),
  })
  pool.on("error", (err) => {
    console.error("[db/pool] idle client error", {
      message: err.message,
      code: (err as { code?: string }).code ?? null,
    })
  })
  const db = drizzle(pool, { schema })
  pools.set(cacheKey, { pool, db })

  return db
}

export async function closeAllAppDbs(): Promise<void> {
  await Promise.all(Array.from(pools.values(), ({ pool }) => pool.end()))
  pools.clear()
}
