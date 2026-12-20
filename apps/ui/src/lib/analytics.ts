"use client"

import { z } from "zod"

const TelemetryPropValueSchema = z.union([z.string(), z.number(), z.boolean()])
const TelemetryPropsSchema = z.record(z.string(), TelemetryPropValueSchema)

const TelemetryEventSchema = z.object({
  name: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9_.-]+$/i),
  props: TelemetryPropsSchema.optional(),
})

export type TelemetryEvent = z.infer<typeof TelemetryEventSchema>

declare global {
  interface Window {
    doNotTrack?: string
    umami?: {
      track: (
        eventName: string,
        eventData?: Record<string, string | number | boolean>
      ) => void
    }
  }
  interface Navigator {
    globalPrivacyControl?: boolean
  }
}

/** Returns true when the browser sends Do Not Track (DNT) or Global Privacy Control (GPC). */
export function isPrivacyOptOut(): boolean {
  if (typeof window === "undefined") return true
  const nav = typeof navigator !== "undefined" ? navigator : undefined
  if (nav?.globalPrivacyControl === true) return true
  const dnt = nav?.doNotTrack ?? window.doNotTrack
  if (dnt === "1" || dnt === "yes") return true

  return false
}

/**
 * Dispatches a PII-free analytics event to first-party cookieless Umami (`/u`)
 * by default (D9), honoring DNT/GPC browser signals.
 */
export function trackEvent(event: TelemetryEvent): boolean {
  if (typeof window === "undefined") return false
  if (isPrivacyOptOut()) return false

  const parsed = TelemetryEventSchema.safeParse(event)
  if (!parsed.success) return false

  try {
    window.umami?.track(parsed.data.name, parsed.data.props)

    return true
  } catch {
    return false
  }
}
