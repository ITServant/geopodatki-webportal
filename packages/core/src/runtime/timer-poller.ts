/**
 * Singletons, chained jittered pollers, and body-drain helpers (F31, F32, Gate P16).
 * Enforces timer, cache, and memory discipline in long-running Node.js processes.
 */

export interface PollerOptions {
  name?: string
  intervalMs: number
  jitterMs?: number
  task: () => Promise<void>
}

export class SingleFlightPoller {
  private readonly name: string
  private readonly intervalMs: number
  private readonly jitterMs: number
  private readonly task: () => Promise<void>
  private timeoutHandle: NodeJS.Timeout | null = null
  private running = false
  private activeTask: Promise<void> | null = null
  private abortController: AbortController | null = null

  constructor(options: PollerOptions) {
    this.name = options.name ?? "unnamed-poller"
    this.intervalMs = options.intervalMs
    this.jitterMs = options.jitterMs ?? Math.min(1000, options.intervalMs * 0.1)
    this.task = options.task
  }

  private scheduleNext(delayMs: number): void {
    if (!this.running) return

    this.timeoutHandle = setTimeout(async () => {
      this.timeoutHandle = null
      if (!this.running) return

      try {
        this.activeTask = this.task()
        await this.activeTask
      } catch (err: unknown) {
        // Log or suppress poller failure so chained poll continues
        console.error(`[SingleFlightPoller:${this.name}] Execution error:`, err)
      } finally {
        this.activeTask = null
      }

      if (this.running) {
        const jitter = (Math.random() - 0.5) * 2 * this.jitterMs
        const nextDelay = Math.max(100, this.intervalMs + jitter)
        this.scheduleNext(nextDelay)
      }
    }, delayMs)

    // Unref timer so it does not keep process alive during exit
    this.timeoutHandle.unref()
  }

  public isRunning(): boolean {
    return this.running
  }

  public start(): void {
    if (this.running) return
    this.running = true
    this.abortController = new AbortController()

    this.scheduleNext(0)
  }

  public async stop(): Promise<void> {
    this.running = false
    if (this.timeoutHandle) {
      clearTimeout(this.timeoutHandle)
      this.timeoutHandle = null
    }

    if (this.abortController) {
      this.abortController.abort()
      this.abortController = null
    }

    if (this.activeTask) {
      try {
        await this.activeTask
      } catch {
        // ignore settle errors during shutdown drain
      }
      this.activeTask = null
    }
  }
}

/**
 * Safely drains or cancels a fetch response body to prevent socket/memory leaks in undici.
 */
export async function drainResponseBody(response: Response): Promise<void> {
  try {
    if (response.body) {
      if (response.body.cancel) {
        await response.body.cancel()
      } else {
        await response.arrayBuffer()
      }
    }
  } catch {
    // ignore drain errors
  }
}

/**
 * Registry for global singletons attached to globalThis[Symbol.for(...)]
 * preventing duplicate module graph instances in Next.js instrumentation / route handlers.
 */
export function getOrCreateSingleton<T>(key: string, factory: () => T): T {
  const sym = Symbol.for(`itservant.platform.${key}`)
  const globalObj = globalThis as Record<symbol, unknown>

  if (!Object.hasOwn(globalObj, sym)) {
    globalObj[sym] = factory()
  }

  return globalObj[sym] as T
}
