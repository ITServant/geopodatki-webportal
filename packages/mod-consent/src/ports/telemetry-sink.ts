import type { ConsentState } from "../domain/consent-state.js"

export interface TelemetryEvent {
  name: string
  payload: Record<string, unknown>
  consentRecordId?: string
  timestamp: Date
}

export interface TelemetrySink {
  dispatch: (
    event: TelemetryEvent,
    consent: ConsentState | null
  ) => Promise<boolean>
}

/** In-memory spy sink for testing Gate P6 short-circuiting */
export class SpyTelemetrySink implements TelemetrySink {
  readonly events: TelemetryEvent[] = []

  async dispatch(
    event: TelemetryEvent,
    consent: ConsentState | null
  ): Promise<boolean> {
    if (!consent || !consent.marketing) {
      return false
    }
    this.events.push(event)

    return true
  }
}
