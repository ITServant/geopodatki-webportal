import type {
  ClaimOptions,
  EnqueueOptions,
  JobRecord,
  SqlExecutor,
} from "./types.js"

export class JobQueue {
  constructor(private readonly sql: SqlExecutor) {}

  public async enqueue<T = unknown>(
    queue: string,
    payload: T,
    opts?: EnqueueOptions
  ): Promise<JobRecord<T> | null> {
    const runAt =
      opts?.runAt instanceof Date
        ? opts.runAt.toISOString()
        : (opts?.runAt ?? null)

    const maxAttempts = opts?.maxAttempts ?? 8
    const dedupeKey = opts?.dedupeKey ?? null
    const payloadJson = JSON.stringify(payload)

    const query = `
      INSERT INTO core.job_queue (queue, dedupe_key, payload, run_at, max_attempts)
      VALUES ($1, $2, $3::jsonb, COALESCE($4::timestamptz, now()), $5)
      ON CONFLICT (queue, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
      RETURNING *;
    `

    const rows = await this.sql<JobRecord<T>>(query, [
      queue,
      dedupeKey,
      payloadJson,
      runAt,
      maxAttempts,
    ])

    return rows[0] ?? null
  }

  public async claim(opts: ClaimOptions): Promise<readonly JobRecord[]> {
    const batchSize = opts.batchSize ?? 10
    const leaseInterval = opts.leaseInterval ?? "60 seconds"

    const query = `
      WITH c AS (
        SELECT id FROM core.job_queue
         WHERE queue = ANY($1::text[])
           AND run_at <= now()
           AND (locked_until IS NULL OR locked_until < now())
         ORDER BY run_at, id
         LIMIT $2
         FOR UPDATE SKIP LOCKED
      )
      UPDATE core.job_queue j
         SET locked_by = $3,
             locked_until = now() + $4::interval,
             attempts = j.attempts + 1
        FROM c
       WHERE j.id = c.id
      RETURNING j.*;
    `

    return this.sql<JobRecord>(query, [
      [...opts.queues],
      batchSize,
      opts.workerId,
      leaseInterval,
    ])
  }

  public async complete(
    jobId: string | number,
    workerId: string
  ): Promise<boolean> {
    const query = `
      WITH d AS (
        DELETE FROM core.job_queue
         WHERE id = $1 AND locked_by = $2
        RETURNING *
      )
      INSERT INTO core.job_archive
      SELECT d.*, now(), 'done'
        FROM d;
    `

    const result = await this.sql(query, [jobId, workerId])

    return result !== null
  }

  public async fail(
    job: JobRecord,
    workerId: string,
    error: Error | string
  ): Promise<boolean> {
    const errorMessage = typeof error === "string" ? error : error.message
    const isExhausted = job.attempts >= job.max_attempts

    if (isExhausted) {
      // Move to dead letter archive
      const deadQuery = `
        WITH d AS (
          DELETE FROM core.job_queue
           WHERE id = $1 AND locked_by = $2
          RETURNING *
        )
        INSERT INTO core.job_archive
        SELECT d.*, now(), 'dead'
          FROM d;
      `
      await this.sql(deadQuery, [job.id, workerId])

      return false
    }

    // Exponential backoff with jitter: 2^attempts * 2s + jitter
    const backoffSeconds = Math.min(
      3600,
      Math.pow(2, job.attempts) * 2 + Math.floor(Math.random() * 5)
    )
    const nextDate = new Date(Date.now() + backoffSeconds * 1000)
    const nextRunAt = nextDate.toISOString()

    const retryQuery = `
      UPDATE core.job_queue
         SET locked_by = NULL,
             locked_until = NULL,
             run_at = $3::timestamptz,
             last_error = $4
       WHERE id = $1 AND locked_by = $2;
    `
    await this.sql(retryQuery, [job.id, workerId, nextRunAt, errorMessage])

    return true
  }

  public async retryAfter(
    job: JobRecord,
    workerId: string,
    retryAfterSeconds: number
  ): Promise<boolean> {
    const retryQuery = `
      UPDATE core.job_queue
         SET locked_by = NULL,
             locked_until = NULL,
             run_at = now() + make_interval(secs => $3),
             last_error = $4
       WHERE id = $1 AND locked_by = $2;
    `
    await this.sql(retryQuery, [
      job.id,
      workerId,
      retryAfterSeconds,
      `retry-after:${String(retryAfterSeconds)}s`,
    ])

    return true
  }

  /** Immediately archives a job as `outcome = 'dead'` (poison pill). */
  public async deadLetter(job: JobRecord, workerId: string): Promise<boolean> {
    const deadQuery = `
      WITH d AS (
        DELETE FROM core.job_queue
         WHERE id = $1 AND locked_by = $2
        RETURNING *
      )
      INSERT INTO core.job_archive
      SELECT d.*, now(), 'dead'
        FROM d;
    `
    const rows = await this.sql(deadQuery, [job.id, workerId])

    return rows !== null
  }

  public async heartbeat(
    jobId: string | number,
    workerId: string,
    leaseInterval = "60 seconds"
  ): Promise<boolean> {
    const query = `
      UPDATE core.job_queue
         SET locked_until = now() + $3::interval
       WHERE id = $1 AND locked_by = $2;
    `
    const rows = await this.sql(query, [jobId, workerId, leaseInterval])

    return rows !== null
  }

  public async acquireCronSlot(
    name: string,
    intervalSeconds: number
  ): Promise<boolean> {
    const intervalSql = `${intervalSeconds} seconds`
    const query = `
      UPDATE core.cron_state
         SET next_run_at = now() + $2::interval,
             last_run_at = now()
       WHERE name = $1
         AND next_run_at <= now()
      RETURNING *;
    `
    const rows = await this.sql(query, [name, intervalSql])

    return rows.length > 0
  }

  public async checkDeadTupleRatio(): Promise<{
    deadTuples: number
    liveTuples: number
    deadRatio: number
  }> {
    const query = `
      SELECT COALESCE(n_dead_tup, 0) as n_dead_tup,
             COALESCE(n_live_tup, 0) as n_live_tup,
             CASE
               WHEN COALESCE(n_live_tup, 0) = 0 THEN 0.0
               ELSE (COALESCE(n_dead_tup, 0)::float / n_live_tup::float)
             END as dead_ratio
        FROM pg_stat_user_tables
       WHERE schemaname = 'core' AND relname = 'job_queue';
    `
    const rows = await this.sql<{
      n_dead_tup: number
      n_live_tup: number
      dead_ratio: number
    }>(query)

    const row = rows[0]

    return {
      deadTuples: row ? Number(row.n_dead_tup) : 0,
      liveTuples: row ? Number(row.n_live_tup) : 0,
      deadRatio: row ? Number(row.dead_ratio) : 0,
    }
  }
}
