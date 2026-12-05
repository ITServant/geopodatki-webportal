export interface CircuitBreakerOptions {
  failureThreshold: number
  openDurationMs: number
  now?: () => number
}

interface ProfileState {
  failures: number
  lastFailureTime: number
  state: "closed" | "open" | "half_open"
}

export class CircuitBreaker {
  private readonly states = new Map<string, ProfileState>()
  private readonly failureThreshold: number
  private readonly openDurationMs: number
  private readonly now: () => number

  constructor(opts: CircuitBreakerOptions) {
    this.failureThreshold = opts.failureThreshold
    this.openDurationMs = opts.openDurationMs
    this.now = opts.now ?? (() => Date.now())
  }

  private getProfileState(id: string): ProfileState {
    let s = this.states.get(id)
    if (!s) {
      s = { failures: 0, lastFailureTime: 0, state: "closed" }
      this.states.set(id, s)
    }

    return s
  }

  isOpen(profileId: string): boolean {
    const s = this.getProfileState(profileId)
    if (s.state === "closed") {
      return false
    }

    const elapsed = this.now() - s.lastFailureTime
    if (elapsed >= this.openDurationMs) {
      s.state = "half_open"

      return false
    }

    return true
  }

  recordSuccess(profileId: string): void {
    const s = this.getProfileState(profileId)
    s.failures = 0
    s.state = "closed"
  }

  recordFailure(profileId: string): void {
    const s = this.getProfileState(profileId)
    s.failures += 1
    s.lastFailureTime = this.now()

    if (s.failures >= this.failureThreshold) {
      s.state = "open"
    }
  }

  reset(profileId?: string): void {
    if (profileId) {
      this.states.delete(profileId)
    } else {
      this.states.clear()
    }
  }
}
