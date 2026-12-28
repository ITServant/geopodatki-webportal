import type { SqlExecutor } from "@itservant/core/worker"
import { describe, expect, it, vi } from "vitest"

import {
  executeFailClosedPipelineRun,
  isRowCountDropTooLarge,
} from "../s51-etl-ingest.js"

function createMockGeoSql(prevRowCount: number | null) {
  const calls: { sql: string; params: readonly unknown[] }[] = []
  const sql: SqlExecutor = async <T = Record<string, unknown>>(
    query: string,
    params: readonly unknown[] = []
  ): Promise<T[]> => {
    calls.push({ sql: query, params })
    if (query.includes("FROM cadastre.dataset_snapshot")) {
      return prevRowCount === null
        ? []
        : ([{ row_count: prevRowCount }] as unknown as T[])
    }

    return [] as T[]
  }

  return { sql, calls }
}

describe("J-Alpha-2: fail-closed pipeline_run guard", () => {
  it("evaluates the 20% row-count drop threshold strictly", () => {
    expect(isRowCountDropTooLarge(null, 0)).toBe(false)
    expect(isRowCountDropTooLarge(0, 0)).toBe(false)
    expect(isRowCountDropTooLarge(1000, 800)).toBe(false) // exact 20% allowed
    expect(isRowCountDropTooLarge(1000, 799)).toBe(true) // > 20% aborts
    expect(isRowCountDropTooLarge(1000, 1200)).toBe(false)
  })

  it("aborts without swapping or advancing dataset_snapshot on > 20% drop", async () => {
    const { sql, calls } = createMockGeoSql(1000)
    const swap = vi.fn(async () => {})
    const onAlert = vi.fn()

    const res = await executeFailClosedPipelineRun(sql, {
      datasetKey: "GURS_KN_PARCELE",
      sourceRegister: "GURS KN",
      datumStanja: "2026-12-28",
      stage: async () => ({ rowCount: 750, datumStanja: "2026-12-28" }),
      swap,
      onAlert,
    })

    expect(res.status).toBe("aborted_drop")
    expect(res.swapped).toBe(false)
    expect(res.prevRowCount).toBe(1000)
    expect(res.rowCount).toBe(750)
    expect(swap).not.toHaveBeenCalled()
    expect(onAlert).toHaveBeenCalledTimes(1)
    expect(onAlert.mock.calls[0]?.[0]?.status).toBe("aborted_drop")

    expect(calls.some((c) => c.sql.includes("'running'"))).toBe(true)
    expect(calls.some((c) => c.sql.includes("'aborted_drop'"))).toBe(true)
    expect(
      calls.some((c) => c.sql.includes("INSERT INTO cadastre.dataset_snapshot"))
    ).toBe(false)
  })

  it("swaps and records 'swapped' without alerting when row count is healthy", async () => {
    const { sql, calls } = createMockGeoSql(1000)
    const swap = vi.fn(async () => {})
    const onAlert = vi.fn()

    const res = await executeFailClosedPipelineRun(sql, {
      datasetKey: "GURS_KN_PARCELE",
      sourceRegister: "GURS KN",
      datumStanja: "2026-12-28",
      stage: async () => ({ rowCount: 950, datumStanja: "2026-12-28" }),
      swap,
      onAlert,
    })

    expect(res.status).toBe("swapped")
    expect(res.swapped).toBe(true)
    expect(swap).toHaveBeenCalledTimes(1)
    expect(onAlert).not.toHaveBeenCalled()
    expect(calls.some((c) => c.sql.includes("'swapped'"))).toBe(true)
  })
})
