import { getAppDb, schema } from "@repo/db"

export const { cpTenants, cpHeartbeats, cpAdvisoryAlerts } = schema

export function getControlPlaneDb() {
  const url =
    process.env.DATABASE_URL_CONTROL_PLANE ??
    process.env.DATABASE_URL ??
    process.env.DATABASE_URL_APP

  if (!url) {
    return null
  }

  return getAppDb(url)
}
