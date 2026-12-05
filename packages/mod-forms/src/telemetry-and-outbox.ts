import {
  type ModuleTelemetryProvider,
  type OutboxTx,
  recordOutboxEvent,
  sanitizeMetricValue,
} from "@itservant/core"

export interface SubmitFormWithOutboxInput {
  brandId: string
  submissionId: string
  formId: string
  version: string
  stage: string
  answers: Record<string, unknown>
  email?: string
  fullName?: string
  phone?: string
}

export async function submitFormWithOutbox(
  tx: OutboxTx,
  input: SubmitFormWithOutboxInput,
  outboxTable?: unknown
): Promise<void> {
  if (tx.query) {
    await tx.query(
      `INSERT INTO mod_forms.form_submissions (id, form_id, version, stage, answers)
       VALUES ($1, $2, $3, $4, $5::jsonb)
       ON CONFLICT (id) DO NOTHING`,
      [
        input.submissionId,
        input.formId,
        input.version,
        input.stage,
        JSON.stringify(input.answers),
      ]
    )
  }

  await recordOutboxEvent(
    tx,
    {
      schemaVersion: 1,
      eventType: "forms.submitted",
      brandId: input.brandId,
      aggregateType: "form_submission",
      aggregateId: input.submissionId,
      payload: {
        submissionId: input.submissionId,
        formId: input.formId,
        stage: input.stage,
        ...(input.email && { email: input.email }),
        ...(input.fullName && { fullName: input.fullName }),
        ...(input.phone && { phone: input.phone }),
      },
    },
    outboxTable
  )
}

export const formsTelemetryProvider: ModuleTelemetryProvider = {
  moduleId: "forms",
  metricKinds: {
    submissions_total: "operational_count",
    unique_contacts_60d: "distinct_humans",
    unconverted_leads_14d: "distinct_humans",
  },
  collect: async (sql, brandId) => {
    const res = await sql.query<{
      submissions_total: number
      unique_contacts_60d: number
      unconverted_leads_14d: number
    }>(
      `SELECT
         (SELECT COUNT(*)::int FROM mod_forms.form_submissions) AS submissions_total,
         (SELECT COUNT(DISTINCT COALESCE(answers->>'email', id))::int
          FROM mod_forms.form_submissions
          WHERE created_at >= NOW() - INTERVAL '60 days') AS unique_contacts_60d,
         (SELECT COUNT(*)::int
          FROM mod_forms.form_submissions f
          WHERE f.created_at < NOW() - INTERVAL '14 days'
            AND NOT EXISTS (
              SELECT 1 FROM core.domain_events e
              WHERE e.brand_id = $1 AND e.event_type = 'commerce.order_settled'
                AND e.payload->>'email' = f.answers->>'email'
            )) AS unconverted_leads_14d`,
      [brandId]
    )

    const row = res.rows?.[0]

    return {
      submissions_total: sanitizeMetricValue(
        row?.submissions_total ?? 0,
        "operational_count"
      ),
      unique_contacts_60d: sanitizeMetricValue(
        row?.unique_contacts_60d ?? 0,
        "distinct_humans"
      ),
      unconverted_leads_14d: sanitizeMetricValue(
        row?.unconverted_leads_14d ?? 0,
        "distinct_humans"
      ),
    }
  },
}
