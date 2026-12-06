import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres"
import { Pool } from "pg"

import * as schema from "./schema/index.js"

export type AppDatabase = NodePgDatabase<typeof schema>

const pools = new Map<string, { pool: Pool; db: AppDatabase }>()

/**
 * Create or reuse a PostgreSQL pool bound strictly to the App Plane schemas
 * (`core,ops,commerce`). Never touches Strapi's `public` schema.
 */
export function getAppDb(connectionString: string): AppDatabase {
  if (!connectionString) {
    throw new Error("DATABASE_URL_APP connection string is required.")
  }

  const existing = pools.get(connectionString)
  if (existing) {
    return existing.db
  }

  const pool = new Pool({
    connectionString,
    connectionTimeoutMillis: 1500,
    query_timeout: 3000,
  })
  const db = drizzle(pool, { schema })
  pools.set(connectionString, { pool, db })

  return db
}

export async function closeAllAppDbs(): Promise<void> {
  await Promise.all(Array.from(pools.values(), ({ pool }) => pool.end()))
  pools.clear()
}
