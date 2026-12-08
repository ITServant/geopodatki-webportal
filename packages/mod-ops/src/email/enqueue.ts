import type { EmailTemplatePayload } from "./templates.js"

export interface EmailSendJobPayload {
  to: string
  replyTo?: string
  templatePayload: EmailTemplatePayload
}

export interface MinimalPgQueryClient {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

export async function enqueueEmailJob(
  client: MinimalPgQueryClient | null | undefined,
  job: EmailSendJobPayload,
  dedupeKey?: string
): Promise<boolean> {
  if (!client) {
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
