export type SqlExecutor = <T = unknown>(
  query: string,
  params?: readonly unknown[]
) => Promise<readonly T[]>

export interface JobRecord<T = unknown> {
  id: string | number
  queue: string
  dedupe_key?: string | null
  payload: T
  run_at: string
  attempts: number
  max_attempts: number
  locked_by?: string | null
  locked_until?: string | null
  last_error?: string | null
  created_at: string
}

export interface EnqueueOptions {
  dedupeKey?: string
  runAt?: Date | string
  maxAttempts?: number
}

export interface ClaimOptions {
  queues: readonly string[]
  batchSize?: number // default 10
  workerId: string
  leaseInterval?: string // default '60 seconds'
}

export interface JobHandlerContext {
  job: JobRecord
  workerId: string
  sql: SqlExecutor
  heartbeat: () => Promise<void>
}

export type JobHandler<T = unknown> = (
  payload: T,
  ctx: JobHandlerContext
) => Promise<void>

/**
 * Signals the worker that a retry should honour the provider's `Retry-After`
 * window instead of the default exponential backoff applied by `queue.fail()`.
 */
export class RetryAfterError extends Error {
  readonly retryAfterSeconds: number

  constructor(seconds: number, message?: string) {
    super(message ?? `Retry after ${String(seconds)}s`)
    this.name = "RetryAfterError"
    this.retryAfterSeconds = seconds
  }
}

/** Signals the worker that the job can never succeed and must be archived. */
export class DeadLetterError extends Error {
  constructor(message = "Dead-lettered job (permanent failure)") {
    super(message)
    this.name = "DeadLetterError"
  }
}

export interface WorkerRunnerOptions {
  sql: SqlExecutor
  workerId?: string
  queues: readonly string[]
  pollIntervalMs?: number // default 1000ms
  idleIntervalMs?: number // default 5000ms
  busyIntervalMs?: number // default 250ms
  leaseInterval?: string // default '60 seconds'
  batchSize?: number // default 5
  shutdownTimeoutMs?: number // default 30000ms
}
