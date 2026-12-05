import { normalizeBrandId } from "@itservant/core"
import { and, eq, sql } from "drizzle-orm"

import type { AppDatabase } from "./client.js"
import { memberships } from "./schema/core.js"

export async function withBrandRlsContext<T>(
  db: AppDatabase,
  brandId: string,
  fn: (
    tx: Parameters<Parameters<AppDatabase["transaction"]>[0]>[0]
  ) => Promise<T>
): Promise<T> {
  const normalizedBrandId = normalizeBrandId(brandId)

  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT set_config('app.brand_id', ${normalizedBrandId}, true)`
    )

    return fn(tx)
  })
}

export async function getUserBrandMembership(params: {
  db: AppDatabase
  userId: string
  brandId: string
}): Promise<null | { role: string }> {
  const normalizedBrandId = normalizeBrandId(params.brandId)
  const [row] = await params.db
    .select({ role: memberships.role })
    .from(memberships)
    .where(
      and(
        eq(memberships.userId, params.userId),
        eq(memberships.brandId, normalizedBrandId)
      )
    )
    .limit(1)

  return row ?? null
}

export async function hasBrandMembership(params: {
  db: AppDatabase
  userId: string
  brandId: string
  allowedRoles?: string[]
}): Promise<boolean> {
  const membership = await getUserBrandMembership(params)

  if (!membership) {
    return false
  }

  if (!params.allowedRoles || params.allowedRoles.length === 0) {
    return true
  }

  return params.allowedRoles.includes(membership.role)
}
