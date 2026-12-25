import type { EmailTemplatePayload } from "./templates.js"

export function resolveResendSenderAddress(): string {
  return (
    process.env.RESEND_FROM?.trim() ||
    process.env.EMAIL_FROM?.trim() ||
    "Geopodatki.si <podpora@geopodatki.si>"
  )
}

export interface EmailAttachment {
  filename: string
  content: Uint8Array | ArrayBuffer | string
  contentType?: string
  /** Content-ID used for inline `<img src="cid:...">` embedding. */
  cid?: string
}

export interface EmailSendJobPayload {
  to: string
  replyTo?: string
  headers?: Record<string, string>
  templatePayload: EmailTemplatePayload
  attachments?: EmailAttachment[]
}

export interface MinimalPgQueryClient {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

export async function isEmailSuppressed(
  client: MinimalPgQueryClient | null | undefined,
  email: string
): Promise<boolean> {
  if (!client || !email) return false
  try {
    const res = await client.query(
      `SELECT 1 FROM ops.email_suppressions WHERE lower(email) = lower($1) LIMIT 1`,
      [email.trim()]
    )

    return res.rows.length > 0
  } catch {
    return false
  }
}

export async function recordEmailSuppression(
  client: MinimalPgQueryClient | null | undefined,
  email: string,
  reason: string,
  source = "resend",
  jobId?: string | null
): Promise<void> {
  if (!client || !email) return
  try {
    await client.query(
      `INSERT INTO ops.email_suppressions (email, reason, source, job_id)
       VALUES (lower($1), $2, $3, $4)
       ON CONFLICT (email) DO UPDATE SET
         reason = EXCLUDED.reason,
         source = EXCLUDED.source,
         job_id = COALESCE(EXCLUDED.job_id, ops.email_suppressions.job_id)`,
      [email.trim(), reason.slice(0, 500), source, jobId ?? null]
    )
  } catch {
    // Non-fatal if ops.email_suppressions is not migrated yet
  }
}

export async function clearEmailSuppressionForReason(
  client: MinimalPgQueryClient | null | undefined,
  email: string,
  reason: string
): Promise<boolean> {
  if (!client || !email || !reason) return false
  try {
    const res = await client.query(
      `DELETE FROM ops.email_suppressions
       WHERE lower(email) = lower($1) AND reason = $2
       RETURNING email`,
      [email.trim(), reason]
    )

    return res.rows.length > 0
  } catch {
    return false
  }
}

export async function enqueueEmailJob(
  client: MinimalPgQueryClient | null | undefined,
  job: EmailSendJobPayload,
  dedupeKey?: string
): Promise<boolean> {
  if (!client) {
    return false
  }

  if (await isEmailSuppressed(client, job.to)) {
    return false
  }

  try {
    await client.query(
      `INSERT INTO core.job_queue (queue, dedupe_key, payload, run_at, max_attempts)
       VALUES ('email.send', $1, $2::jsonb, now(), 5)
       ON CONFLICT (queue, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`,
      [dedupeKey ?? null, JSON.stringify(job)]
    )

    return true
  } catch {
    return false
  }
}
