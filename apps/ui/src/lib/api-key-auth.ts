import { hashApiKey } from "@itservant/mod-ops"
import { getAppDb } from "@repo/db"

interface DrizzleSessionClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

export async function validateOpsApiKey(
  rawKey: string | null | undefined
): Promise<{ valid: boolean; userId?: string; keyId?: string }> {
  if (!rawKey?.trim()) return { valid: false }
  const conn = process.env.DATABASE_URL_APP?.trim()
  if (!conn) return { valid: false }

  const db = getAppDb(conn) as unknown as {
    $client?: DrizzleSessionClient
    session?: { client?: DrizzleSessionClient }
  }
  const client = db.$client ?? db.session?.client
  if (!client) return { valid: false }

  const keyHash = hashApiKey(rawKey.trim())
  try {
    const res = await client.query(
      `UPDATE ops.api_key
       SET request_count = request_count + 1
       WHERE key_hash = $1 AND revoked_at IS NULL
       RETURNING id::text AS id, user_id`,
      [keyHash]
    )
    const row = res.rows[0] as undefined | { id: string; user_id: string }
    if (!row) return { valid: false }

    return { valid: true, keyId: row.id, userId: row.user_id }
  } catch {
    return { valid: false }
  }
}
