import {
  type ModuleTelemetryProvider,
  sanitizeMetricValue,
} from "@itservant/core"

export const crmTelemetryProvider: ModuleTelemetryProvider = {
  moduleId: "crm",
  metricKinds: {
    active_contacts_total: "distinct_humans",
    new_contacts_30d: "distinct_humans",
    stale_leads_no_followup_14d: "distinct_humans",
  },
  collect: async (sql, brandId) => {
    const res = await sql.query<{
      active_contacts_total: number
      new_contacts_30d: number
      stale_leads_no_followup_14d: number
    }>(
      `SELECT
         (SELECT COUNT(*)::int FROM mod_crm.contacts WHERE brand_id = $1) AS active_contacts_total,
         (SELECT COUNT(*)::int FROM mod_crm.contacts WHERE brand_id = $1 AND created_at >= NOW() - INTERVAL '30 days') AS new_contacts_30d,
         (SELECT COUNT(*)::int FROM mod_crm.contacts WHERE brand_id = $1 AND lifecycle_stage = 'lead' AND last_interaction_at < NOW() - INTERVAL '14 days') AS stale_leads_no_followup_14d`,
      [brandId]
    )

    const row = res.rows?.[0]

    return {
      active_contacts_total: sanitizeMetricValue(
        row?.active_contacts_total ?? 0,
        "distinct_humans"
      ),
      new_contacts_30d: sanitizeMetricValue(
        row?.new_contacts_30d ?? 0,
        "distinct_humans"
      ),
      stale_leads_no_followup_14d: sanitizeMetricValue(
        row?.stale_leads_no_followup_14d ?? 0,
        "distinct_humans"
      ),
    }
  },
}
