"use client"

import { z } from "zod"

import { getConsent } from "@/lib/cookie-consent"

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
    umami?: {
      track: (
        eventName: string,
        eventData?: Record<string, string | number | boolean>
      ) => void
    }
  }
}

/**
 * Dispatches a PII-free analytics event to same-origin Umami (`/u`) strictly
 * when `getConsent()?.analytics === true`.
 */
export function trackEvent(event: TelemetryEvent): boolean {
  if (typeof window === "undefined") return false
  if (getConsent()?.analytics !== true) return false

  const parsed = TelemetryEventSchema.safeParse(event)
  if (!parsed.success) return false

  try {
    window.umami?.track(parsed.data.name, parsed.data.props)

    return true
  } catch {
    return false
  }
}
