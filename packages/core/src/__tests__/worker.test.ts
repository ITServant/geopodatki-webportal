import { describe, expect, it, vi } from "vitest"

import { capiRetryHandler, orderExpireHandler } from "../worker/handlers.js"
import { JobQueue } from "../worker/queue.js"
import { WorkerRunner } from "../worker/runner.js"
import {
  DeadLetterError,
  RetryAfterError,
  type JobRecord,
  type SqlExecutor,
} from "../worker/types.js"

function toIso(ms: number): string {
  const date = new Date(ms)

  return date.toISOString()
}

function createMockDb() {
  const queueRows = new Map<number, JobRecord>()
  const archiveRows: (JobRecord & { outcome: string })[] = []
  const cronMap = new Map<
    string,
    { next_run_at: Date; last_run_at: Date | null }
  >()
  let autoId = 1

  const sql: SqlExecutor = async <T = unknown>(
    query: string,
    params?: readonly unknown[]
  ): Promise<readonly T[]> => {
    const q = query.trim().replaceAll(/\s+/g, " ")

    if (q.includes("INSERT INTO core.job_queue")) {
      const queueName = params?.[0] as string
      const dedupeKey = params?.[1] as string | null
      const payload = JSON.parse(params?.[2] as string)
      const runAt = (params?.[3] as string) || toIso(Date.now())
      const maxAttempts = (params?.[4] as number) || 8

      if (dedupeKey) {
        for (const row of queueRows.values()) {
          if (row.queue === queueName && row.dedupe_key === dedupeKey) {
            return [] as unknown as readonly T[]
          }
        }
      }

      const id = autoId++
      const record: JobRecord = {
        id,
        queue: queueName,
        dedupe_key: dedupeKey,
        payload,
        run_at: runAt,
        attempts: 0,
        max_attempts: maxAttempts,
        locked_by: null,
        locked_until: null,
        last_error: null,
        created_at: toIso(Date.now()),
      }
      queueRows.set(id, record)

      return [record] as unknown as readonly T[]
    }

    if (q.includes("WITH c AS") && q.includes("FOR UPDATE SKIP LOCKED")) {
      const queues = (params?.[0] as string[]) || []
      const limit = (params?.[1] as number) || 10
      const workerId = params?.[2] as string

      const now = new Date()
      const eligible: JobRecord[] = []

      for (const row of queueRows.values()) {
        if (queues.includes(row.queue)) {
          const runAtDate = new Date(row.run_at)
          const lockedUntilDate = row.locked_until
            ? new Date(row.locked_until)
            : null

          if (runAtDate <= now && (!lockedUntilDate || lockedUntilDate < now)) {
            eligible.push(row)
            if (eligible.length >= limit) break
          }
        }
      }

      const updated: JobRecord[] = []
      for (const item of eligible) {
        item.locked_by = workerId
        item.locked_until = toIso(Date.now() + 60_000)
        item.attempts += 1
        updated.push({ ...item })
      }

      return updated as unknown as readonly T[]
    }

    if (q.includes("DELETE FROM core.job_queue") && q.includes("'done'")) {
      const jobId = Number(params?.[0])
      const workerId = params?.[1] as string
      const row = queueRows.get(jobId)

      if (row && row.locked_by === workerId) {
        queueRows.delete(jobId)
        archiveRows.push({ ...row, outcome: "done" })

        return [row] as unknown as readonly T[]
      }

      return [] as unknown as readonly T[]
    }

    if (q.includes("DELETE FROM core.job_queue") && q.includes("'dead'")) {
      const jobId = Number(params?.[0])
      const workerId = params?.[1] as string
      const row = queueRows.get(jobId)

      if (row && row.locked_by === workerId) {
        queueRows.delete(jobId)
        archiveRows.push({ ...row, outcome: "dead" })

        return [row] as unknown as readonly T[]
      }

      return [] as unknown as readonly T[]
    }

    if (q.includes("UPDATE core.job_queue") && q.includes("locked_by = NULL")) {
      const jobId = Number(params?.[0])
      const workerId = params?.[1] as string
      const runAt = params?.[2] as string
      const lastError = params?.[3] as string

      const row = queueRows.get(jobId)
      if (row && row.locked_by === workerId) {
        row.locked_by = null
        row.locked_until = null
        row.run_at = runAt
        row.last_error = lastError

        return [row] as unknown as readonly T[]
      }

      return [] as unknown as readonly T[]
    }

    if (
      q.includes("UPDATE core.job_queue") &&
      q.includes("locked_until = now() +")
    ) {
      const jobId = Number(params?.[0])
      const workerId = params?.[1] as string
      const row = queueRows.get(jobId)

      if (row && row.locked_by === workerId) {
        row.locked_until = toIso(Date.now() + 60_000)

        return [row] as unknown as readonly T[]
      }

      return [] as unknown as readonly T[]
    }

    if (q.includes("UPDATE core.cron_state")) {
      const name = params?.[0] as string
      const state = cronMap.get(name) ?? {
        next_run_at: new Date(Date.now() - 1000),
        last_run_at: null,
      }

      if (state.next_run_at <= new Date()) {
        state.next_run_at = new Date(Date.now() + 60_000)
        state.last_run_at = new Date()
        cronMap.set(name, state)

        return [{ name, ...state }] as unknown as readonly T[]
      }

      return [] as unknown as readonly T[]
    }

    if (q.includes("pg_stat_user_tables")) {
      return [
        { n_dead_tup: 10, n_live_tup: 100, dead_ratio: 0.1 },
      ] as unknown as readonly T[]
    }

    return [] as unknown as readonly T[]
  }

  return { sql, queueRows, archiveRows }
}

describe("P2-003 & P2-006: PostgreSQL JobQueue & WorkerRunner (F11, F23)", () => {
  it("enqueues jobs and enforces deduplication key", async () => {
    const { sql, queueRows } = createMockDb()
    const queue = new JobQueue(sql)

    const job1 = await queue.enqueue(
      "order.expire",
      { orderId: "ord-1" },
      { dedupeKey: "ord-1" }
    )
    expect(job1).not.toBeNull()
    expect(queueRows.size).toBe(1)

    const job2 = await queue.enqueue(
      "order.expire",
      { orderId: "ord-1" },
      { dedupeKey: "ord-1" }
    )
    expect(job2).toBeNull()
    expect(queueRows.size).toBe(1)
  })

  it("claims jobs with lease and increments attempts", async () => {
    const { sql } = createMockDb()
    const queue = new JobQueue(sql)

    await queue.enqueue("order.expire", { orderId: "ord-1" })
    await queue.enqueue("other.queue", { data: 123 })

    const claimed = await queue.claim({
      queues: ["order.expire"],
      batchSize: 5,
      workerId: "worker-test-1",
    })

    expect(claimed.length).toBe(1)
    expect(claimed[0]?.queue).toBe("order.expire")
    expect(claimed[0]?.attempts).toBe(1)
    expect(claimed[0]?.locked_by).toBe("worker-test-1")
  })

  it("completes job by moving out of hot table into job_archive", async () => {
    const { sql, queueRows, archiveRows } = createMockDb()
    const queue = new JobQueue(sql)

    await queue.enqueue("order.expire", { orderId: "ord-1" })
    const [claimed] = await queue.claim({
      queues: ["order.expire"],
      workerId: "worker-test-1",
    })
    expect(claimed).toBeDefined()

    await queue.complete(claimed!.id, "worker-test-1")
    expect(queueRows.size).toBe(0)
    expect(archiveRows.length).toBe(1)
    expect(archiveRows[0]?.outcome).toBe("done")
  })

  it("retries failed job with exponential backoff and archives dead letter when max_attempts reached", async () => {
    const { sql, queueRows, archiveRows } = createMockDb()
    const queue = new JobQueue(sql)

    await queue.enqueue(
      "order.expire",
      { orderId: "ord-fail" },
      { maxAttempts: 2 }
    )

    const [claim1] = await queue.claim({
      queues: ["order.expire"],
      workerId: "worker-1",
    })
    const willRetry1 = await queue.fail(
      claim1!,
      "worker-1",
      new Error("DB connection timeout")
    )
    expect(willRetry1).toBe(true)
    expect(queueRows.size).toBe(1)
    expect(archiveRows.length).toBe(0)

    queueRows.get(Number(claim1!.id))!.run_at = toIso(Date.now() - 1000)

    const [claim2] = await queue.claim({
      queues: ["order.expire"],
      workerId: "worker-1",
    })
    const willRetry2 = await queue.fail(
      claim2!,
      "worker-1",
      new Error("Fatal poison pill")
    )
    expect(willRetry2).toBe(false)
    expect(queueRows.size).toBe(0)
    expect(archiveRows.length).toBe(1)
    expect(archiveRows[0]?.outcome).toBe("dead")
  })

  it("acquires single winning cron slot (PgBouncer-safe)", async () => {
    const { sql } = createMockDb()
    const queue = new JobQueue(sql)

    const winner1 = await queue.acquireCronSlot(
      "mod-commerce/expire-pending-orders",
      60
    )
    expect(winner1).toBe(true)

    const winner2 = await queue.acquireCronSlot(
      "mod-commerce/expire-pending-orders",
      60
    )
    expect(winner2).toBe(false)
  })

  it("WorkerRunner processes queued jobs and executes registered handler", async () => {
    const { sql, archiveRows } = createMockDb()
    const queue = new JobQueue(sql)
    await queue.enqueue("order.expire", { orderId: "ord-handler-test" })

    const runner = new WorkerRunner({
      sql,
      queues: ["order.expire"],
      workerId: "runner-test-1",
    })

    const handlerSpy = vi.fn().mockResolvedValue(undefined)
    runner.registerHandler("order.expire", handlerSpy)

    const processed = await runner.tick()
    expect(processed).toBe(1)
    expect(handlerSpy).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: "ord-handler-test" }),
      expect.objectContaining({ workerId: "runner-test-1" })
    )

    expect(archiveRows.length).toBe(1)
    expect(archiveRows[0]?.outcome).toBe("done")
  })

  it("F27: capiRetryHandler verifies consent audit record before dispatch", async () => {
    const executedSql: string[] = []
    const sql: SqlExecutor = async <T = unknown>(
      query: string,
      params?: readonly unknown[]
    ) => {
      executedSql.push(query)

      if (query.includes("FROM mod_consent.consent_audit")) {
        const id = params?.[0] as string
        if (id === "consent-valid") {
          return [
            { id, withdrawn_at: null, purposes: { marketing: true } },
          ] as unknown as readonly T[]
        }
        if (id === "consent-withdrawn") {
          return [
            {
              id,
              withdrawn_at: "2026-11-05T12:00:00Z",
              purposes: { marketing: true },
            },
          ] as unknown as readonly T[]
        }
      }

      return [] as unknown as readonly T[]
    }

    const mockJob = { id: 1, queue: "capi.retry" } as unknown as JobRecord

    await capiRetryHandler(
      {
        consentRecordId: "consent-valid",
        eventId: "ev-1",
        eventName: "Purchase",
        eventData: { value: 100 },
      },
      {
        job: mockJob,
        workerId: "test-w",
        sql,
        heartbeat: vi.fn(),
      }
    )

    await capiRetryHandler(
      {
        consentRecordId: "consent-withdrawn",
        eventId: "ev-2",
        eventName: "Purchase",
        eventData: { value: 200 },
      },
      {
        job: mockJob,
        workerId: "test-w",
        sql,
        heartbeat: vi.fn(),
      }
    )

    expect(executedSql.length).toBe(2)
  })

  it("orderExpireHandler marks pending orders expired", async () => {
    const queries: string[] = []
    const sql: SqlExecutor = async <T = unknown>(query: string) => {
      queries.push(query)

      return [] as unknown as readonly T[]
    }

    await orderExpireHandler(
      { orderId: "ord-123", expiryMinutes: 15 },
      {
        job: { id: 1, queue: "order.expire" } as unknown as JobRecord,
        workerId: "worker-1",
        sql,
        heartbeat: vi.fn(),
      }
    )

    expect(queries.length).toBe(1)
    expect(queries[0]).toContain("UPDATE mod_commerce.orders")
  })
})

describe("B1: WorkerRunner RetryAfterError / DeadLetterError", () => {
  it("honours RetryAfterError by scheduling the retry-after window instead of backoff", async () => {
    const { sql, queueRows } = createMockDb()
    const queue = new JobQueue(sql)
    const runner = new WorkerRunner({
      sql,
      queues: ["worker.retry_after"],
      workerId: "w1",
    })
    runner.registerHandler("worker.retry_after", async () => {
      throw new RetryAfterError(120, "provider asked to wait")
    })

    await queue.enqueue("worker.retry_after", {})
    await runner.tick()

    expect(queueRows.size).toBe(1)
    const row = Array.from(queueRows.values())[0]!
    expect(row.last_error).toContain("retry-after:120s")
  })

  it("archives DeadLetterError with outcome = dead immediately", async () => {
    const { sql, queueRows, archiveRows } = createMockDb()
    const runner = new WorkerRunner({
      sql,
      queues: ["worker.dead_letter"],
      workerId: "w2",
    })
    runner.registerHandler("worker.dead_letter", async () => {
      throw new DeadLetterError("cannot retry")
    })

    const deadLetterQueue = new JobQueue(sql)
    await deadLetterQueue.enqueue("worker.dead_letter", {})
    await runner.tick()

    expect(queueRows.size).toBe(0)
    expect(archiveRows.length).toBe(1)
    expect(archiveRows[0]!.outcome).toBe("dead")
  })
})
