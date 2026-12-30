export interface MinimalPgQueryClient {
  query: (
    text: string,
    params?: unknown[]
  ) => Promise<{ rows: Record<string, unknown>[] }>
}

/**
 * Safely sanitize a post-login callback path so only same-origin relative
 * paths are allowed (rejects absolute URLs, `//`, and `/\` open redirects).
 */
export function resolveSafeCallbackPath(raw: unknown): string {
  if (typeof raw !== "string") return "/racun"
  const trimmed = raw.trim()
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\")
  ) {
    return "/racun"
  }

  return trimmed
}

/**
 * Parse a timestamp strictly as UTC and return whether it has expired relative
 * to `now`. Prevents CET/CEST local-timezone shifts when a DB driver returns a
 * naive ISO timestamp without a trailing `Z` or offset.
 */
export function isTokenExpiredUtc(
  expiresAt: string | Date | null | undefined,
  now: Date = new Date()
): boolean {
  if (!expiresAt) return true

  let expiresMs: number
  if (expiresAt instanceof Date) {
    expiresMs = expiresAt.getTime()
  } else if (typeof expiresAt === "string") {
    const trimmed = expiresAt.trim()
    if (!trimmed) return true
    const hasExplicitTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)
    const normalized = hasExplicitTz ? trimmed : `${trimmed.replace(" ", "T")}Z`
    expiresMs = Date.parse(normalized)
  } else {
    return true
  }

  if (!Number.isFinite(expiresMs)) return true

  return expiresMs <= now.getTime()
}

/**
 * Activate any `ops.company_member` rows in `invited` (povabljen) status that
 * match the newly authenticated user's verified email address.
 *
 * Safe and idempotent: rows already `active` or `revoked` are untouched.
 */
export async function activateInvitedMemberships(
  client: MinimalPgQueryClient,
  params: { userId: string; email: string }
): Promise<number> {
  const userId = params.userId.trim()
  const email = params.email.trim().toLowerCase()
  if (!userId || !email) return 0

  const res = await client.query(
    `UPDATE ops.company_member
     SET user_id = $1,
         status = 'active',
         invite_token_hash = NULL,
         accepted_at = COALESCE(accepted_at, now())
     WHERE LOWER(TRIM(invited_email)) = $2
       AND status = 'invited'
     RETURNING id, company_id, role`,
    [userId, email]
  )

  const activated = res.rows ?? []
  for (const row of activated) {
    const memberId = typeof row.id === "string" ? row.id : ""
    const companyId = typeof row.company_id === "string" ? row.company_id : ""
    if (!memberId || !companyId) continue
    const role = typeof row.role === "string" ? row.role : "member"
    try {
      await client.query(
        `INSERT INTO ops.company_audit_log (
           company_id, actor_user_id, action, target_ref, metadata
         ) VALUES ($1, $2, 'team.accept_invite', $3, $4::jsonb)`,
        [
          companyId,
          userId,
          memberId,
          JSON.stringify({ email, role, via: "magic_link_login" }),
        ]
      )
    } catch {
      // Non-fatal: membership activation already succeeded
    }
  }

  return activated.length
}
