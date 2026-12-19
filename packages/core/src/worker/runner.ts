import { randomUUID } from "node:crypto"

import { JobQueue } from "./queue.js"
import {
  DeadLetterError,
  RetryAfterError,
  type JobHandler,
  type JobRecord,
  type WorkerRunnerOptions,
} from "./types.js"

export class WorkerRunner {
  private readonly queue: JobQueue
  private readonly workerId: string
  private readonly queues: readonly string[]
  private readonly idleIntervalMs: number
  private readonly busyIntervalMs: number
  private readonly leaseInterval: string
  private readonly batchSize: number
  private readonly shutdownTimeoutMs: number

  private readonly handlers = new Map<string, JobHandler>()
  private readonly inFlightJobs = new Set<Promise<void>>()

  private isRunning = false
  private isStopping = false
  private pollTimeout: NodeJS.Timeout | null = null
  private lastClaimTimestamp: number | null = null

  constructor(opts: WorkerRunnerOptions) {
    this.queue = new JobQueue(opts.sql)
    this.workerId = opts.workerId ?? `worker-${randomUUID()}`
    this.queues = opts.queues
    this.idleIntervalMs = opts.idleIntervalMs ?? 5000
    this.busyIntervalMs = opts.busyIntervalMs ?? 250
    this.leaseInterval = opts.leaseInterval ?? "60 seconds"
    this.batchSize = opts.batchSize ?? 5
    this.shutdownTimeoutMs = opts.shutdownTimeoutMs ?? 30_000
  }

  // -------------------------------------------------------------
  // Private Helper Methods (ordered before public methods)
  // -------------------------------------------------------------

  private async executeJob(job: JobRecord): Promise<void> {
    const handler = this.handlers.get(job.queue)
    if (!handler) {
      await this.queue.fail(
        job,
        this.workerId,
        new Error(`No handler registered for queue "${job.queue}"`)
      )

      return
    }

    const heartbeatTimer = setInterval(async () => {
      try {
        await this.queue.heartbeat(job.id, this.workerId, this.leaseInterval)
      } catch {
        // heartbeat error ignored
      }
    }, 20_000)

    try {
      await handler(job.payload, {
        job,
        workerId: this.workerId,
        sql: this.queue["sql"],
        heartbeat: async () => {
          await this.queue.heartbeat(job.id, this.workerId, this.leaseInterval)
        },
      })

      await this.queue.complete(job.id, this.workerId)
    } catch (error) {
      if (error instanceof RetryAfterError) {
        // Honour the provider Retry-After window instead of backoff (D12).
        await this.queue.retryAfter(job, this.workerId, error.retryAfterSeconds)
      } else if (error instanceof DeadLetterError) {
        // Permanent failure: archive immediately with outcome = 'dead'.
        await this.queue.deadLetter(job, this.workerId)
      } else {
        await this.queue.fail(
          job,
          this.workerId,
          error instanceof Error ? error : new Error(String(error))
        )
      }
    } finally {
      clearInterval(heartbeatTimer)
    }
  }

  private scheduleNextTick(delayMs: number): void {
    if (!this.isRunning || this.isStopping) return

    this.pollTimeout = setTimeout(async () => {
      try {
        const processedCount = await this.tick()

        if (processedCount > 0) {
          const jitter = Math.random() * 50
          this.scheduleNextTick(this.busyIntervalMs + jitter)
        } else {
          const jitter = (Math.random() - 0.5) * 1000
          const delay = Math.max(1000, this.idleIntervalMs + jitter)
          this.scheduleNextTick(delay)
        }
      } catch {
        this.scheduleNextTick(this.idleIntervalMs)
      }
    }, delayMs)
  }

  // -------------------------------------------------------------
  // Public Interface Methods
  // -------------------------------------------------------------

  public registerHandler<T = unknown>(
    queueName: string,
    handler: JobHandler<T>
  ): void {
    this.handlers.set(queueName, handler as JobHandler)
  }

  public getLastClaimTimestamp(): number | null {
    return this.lastClaimTimestamp
  }

  public getInFlightCount(): number {
    return this.inFlightJobs.size
  }

  public start(): void {
    if (this.isRunning) return
    this.isRunning = true
    this.isStopping = false

    this.scheduleNextTick(0)
  }

  public async stop(): Promise<void> {
    this.isStopping = true
    this.isRunning = false

    if (this.pollTimeout) {
      clearTimeout(this.pollTimeout)
      this.pollTimeout = null
    }

    if (this.inFlightJobs.size === 0) return

    const drainPromise = Promise.all(this.inFlightJobs)
    const timeoutPromise = new Promise<void>((resolve) => {
      setTimeout(resolve, this.shutdownTimeoutMs)
    })

    await Promise.race([drainPromise, timeoutPromise])
  }

  public async tick(): Promise<number> {
    if (this.isStopping) return 0

    const claimed = await this.queue.claim({
      queues: this.queues,
      batchSize: this.batchSize,
      workerId: this.workerId,
      leaseInterval: this.leaseInterval,
    })

    this.lastClaimTimestamp = Date.now()

    if (claimed.length === 0) {
      return 0
    }

    for (const job of claimed) {
      const task = this.executeJob(job)
      this.inFlightJobs.add(task)
      // eslint-disable-next-line unicorn/prefer-await
      task.finally(() => {
        this.inFlightJobs.delete(task)
      })
    }

    return claimed.length
  }
}
