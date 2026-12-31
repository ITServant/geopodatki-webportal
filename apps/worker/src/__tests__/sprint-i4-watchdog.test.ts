import { describe, expect, it, vi } from "vitest"

import {
  runDatasetFreshnessWatch,
  runPisrsApiLegislationWatch,
} from "../legislative-dataset-watchdog.js"

describe("Sprint I4: PISRS API legislation & dataset freshness watchdogs", () => {
  it("skips cleanly when PISRS_API_TOKEN is unset", async () => {
    const logger = { info: vi.fn(), warn: vi.fn() }
    const appSql = vi.fn()
    const fetchFn = vi.fn()

    const res = await runPisrsApiLegislationWatch({
      appSql,
      pisrsApiToken: "",
      fetchFn,
      logger,
    })

    expect(res.skipped).toBe(true)
    expect(res.changed).toBe(false)
    expect(fetchFn).not.toHaveBeenCalled()
    expect(appSql).not.toHaveBeenCalled()
    expect(logger.info).toHaveBeenCalledTimes(1)
  })

  it("alerts once on new PISRS hash and deduplicates on unchanged hash", async () => {
    const storedCronKeys = new Set<string>()
    const advisoryInserts: unknown[][] = []
    const emailInserts: unknown[][] = []

    const appSql = vi.fn(async (query: string, params?: readonly unknown[]) => {
      if (query.includes("SELECT name FROM core.cron_state")) {
        const key = String(params?.[0] ?? "")

        return storedCronKeys.has(key) ? [{ name: key }] : []
      }
      if (query.includes("INSERT INTO core.cron_state")) {
        storedCronKeys.add(String(params?.[0] ?? ""))

        return []
      }
      if (query.includes("INSERT INTO control_plane.advisory_alerts")) {
        advisoryInserts.push([...(params ?? [])])

        return []
      }
      if (query.includes("INSERT INTO core.job_queue")) {
        emailInserts.push([...(params ?? [])])

        return [{ id: 1 }]
      }

      return []
    })

    const mockPayload = {
      items: [
        {
          eva: "ZAKO8244",
          naziv: "Gradbeni zakon (GZ-1)",
          predpisiKiPosegajo: ["GZ-1C"],
          podrejeniPredpisi: ["Uredba 2027"],
          datumUveljavitve: "2027-01-01",
        },
      ],
    }

    const fetchFn = vi.fn(async () =>
      Response.json(mockPayload, {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    )

    const first = await runPisrsApiLegislationWatch({
      appSql: appSql as never,
      pisrsApiToken: "test-token",
      adminAlertEmail: "ops@geopodatki.si",
      fetchFn,
      now: new Date("2026-12-25T05:00:00Z"),
    })

    expect(first.skipped).toBe(false)
    expect(first.changed).toBe(true)
    expect(first.alertInserted).toBe(true)
    expect(first.emailEnqueued).toBe(true)
    expect(advisoryInserts).toHaveLength(1)
    expect(emailInserts).toHaveLength(1)
    const enqueuedPayload = JSON.parse(
      String(emailInserts[0]?.[1] ?? "{}")
    ) as {
      templatePayload?: {
        template?: string
        alertKind?: string
        titleSl?: string
      }
    }
    expect(enqueuedPayload.templatePayload?.template).toBe("admin_ops_alert")
    expect(enqueuedPayload.templatePayload?.alertKind).toBe(
      "legislation_change"
    )
    expect(enqueuedPayload.templatePayload?.titleSl).toBeTruthy()

    // Second run with identical payload must NOT duplicate alerts or emails
    const second = await runPisrsApiLegislationWatch({
      appSql: appSql as never,
      pisrsApiToken: "test-token",
      adminAlertEmail: "ops@geopodatki.si",
      fetchFn,
      now: new Date("2026-12-26T05:00:00Z"),
    })

    expect(second.changed).toBe(false)
    expect(second.alertInserted).toBe(false)
    expect(second.emailEnqueued).toBe(false)
    expect(advisoryInserts).toHaveLength(1)
    expect(emailInserts).toHaveLength(1)
  })

  it("flags datasets older than 90 days once per refresh cycle", async () => {
    const storedCronKeys = new Set<string>()
    const advisoryInserts: unknown[][] = []

    const appSql = vi.fn(async (query: string, params?: readonly unknown[]) => {
      if (query.includes("SELECT name FROM core.cron_state")) {
        const key = String(params?.[0] ?? "")

        return storedCronKeys.has(key) ? [{ name: key }] : []
      }
      if (query.includes("INSERT INTO core.cron_state")) {
        storedCronKeys.add(String(params?.[0] ?? ""))

        return []
      }
      if (query.includes("INSERT INTO control_plane.advisory_alerts")) {
        advisoryInserts.push([...(params ?? [])])

        return []
      }

      return []
    })

    const geoSql = vi.fn(async () => [
      {
        dataset_key: "gurs_etn",
        source: "GURS ETN",
        as_of: "2026-09-01",
        updated_at: "2026-09-02T00:00:00Z",
      },
      {
        dataset_key: "gurs_kn",
        source: "GURS KN",
        as_of: "2026-12-10",
        updated_at: "2026-12-10T00:00:00Z",
      },
    ])

    const now = new Date("2026-12-25T05:00:00Z")
    const first = await runDatasetFreshnessWatch({
      appSql: appSql as never,
      geoSql: geoSql as never,
      staleDays: 90,
      now,
    })

    expect(first.checkedCount).toBe(2)
    expect(first.staleLayers).toHaveLength(1)
    expect(first.staleLayers[0]?.datasetKey).toBe("gurs_etn")
    expect(first.staleLayers[0]?.alerted).toBe(true)
    expect(advisoryInserts).toHaveLength(1)

    // Running again before refresh must deduplicate
    const second = await runDatasetFreshnessWatch({
      appSql: appSql as never,
      geoSql: geoSql as never,
      staleDays: 90,
      now: new Date("2027-01-01T05:00:00Z"),
    })
    expect(second.staleLayers[0]?.alerted).toBe(false)
    expect(advisoryInserts).toHaveLength(1)
  })
})
