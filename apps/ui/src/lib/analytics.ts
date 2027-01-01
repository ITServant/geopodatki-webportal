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

export const UMAMI_BEFORE_SEND_NAME = "gpUmamiBeforeSend"

declare global {
  interface Window {
    doNotTrack?: string
    gpUmamiBeforeSend?: (
      type: string,
      payload: Record<string, unknown>
    ) => Record<string, unknown> | false
    umamiConfig?: {
      beforeSend?: (
        type: string,
        payload: Record<string, unknown>
      ) => Record<string, unknown> | false
    }
    umami?: {
      track: (
        eventName: string,
        eventData?: Record<string, string | number | boolean>
      ) => void
      captureException?: (
        error: unknown,
        options?: { tags?: Record<string, string> }
      ) => void
    }
  }
  interface Navigator {
    globalPrivacyControl?: boolean
  }
}

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi
const SI_TAX_ID_RE = /\bSI\s?\d{8}\b/gi
const TOKEN_RE = /\b(?:tok|token|key|secret|sk|pk|eyJ)[\w.-]{16,}\b/gi
const PARCEL_PATH_RE =
  /^(\/(?:sl|en|de))?\/(analiza|povzetek)\/[^/?#]+\/[^/?#]+(?:\/.*)?$/

/**
 * Strips query parameters and hash fragments and normalizes dynamic parcel paths:
 * - `/analiza/<ko>/<st>` -> `/analiza/:ko/:st`
 * - `/povzetek/<ko>/<st>` -> `/povzetek/:ko/:st`
 * Preserves public marketing/SEO paths such as `/obcine/<slug>`, `/cenik`, `/legalizacija`.
 */
export function normalizeUmamiUrl(rawUrl: string): string {
  if (!rawUrl) return rawUrl

  let pathname: string
  let originPrefix = ""

  if (/^https?:\/\//i.test(rawUrl)) {
    try {
      const parsed = new URL(rawUrl)
      originPrefix = parsed.origin
      pathname = parsed.pathname
    } catch {
      pathname = rawUrl.split(/[?#]/, 1)[0] ?? rawUrl
    }
  } else {
    pathname = rawUrl.split(/[?#]/, 1)[0] ?? rawUrl
    if (pathname && !pathname.startsWith("/")) {
      pathname = `/${pathname}`
    }
  }

  const normalized = pathname.replace(PARCEL_PATH_RE, (_, locale, section) => {
    const prefix = typeof locale === "string" ? locale : ""

    return `${prefix}/${section}/:ko/:st`
  })

  return `${originPrefix}${normalized}`
}

/** Scrubs accidental email, SI tax ID, or token patterns from strings. */
export function scrubPiiString(value: string): string {
  return value
    .replaceAll(EMAIL_RE, "[redacted-email]")
    .replaceAll(SI_TAX_ID_RE, "[redacted-taxid]")
    .replaceAll(TOKEN_RE, "[redacted-token]")
}

/** Recursively scrubs strings in event/error payloads before sending to Umami. */
export function scrubUmamiPayload<T>(value: T): T {
  if (typeof value === "string") {
    return scrubPiiString(value) as T
  }
  if (Array.isArray(value)) {
    return value.map((item) => scrubUmamiPayload(item)) as T
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value)) {
      if (["url", "referrer", "path"].includes(key)) {
        out[key] = typeof entry === "string" ? normalizeUmamiUrl(entry) : entry
      } else {
        out[key] = scrubUmamiPayload(entry)
      }
    }

    return out as T
  }

  return value
}

/**
 * Global Umami `beforeSend` hook: strips query/hash, anonymizes parcel URLs,
 * and scrubs accidental PII patterns from event and error payloads.
 */
export function umamiBeforeSend(
  _type: string,
  payload: Record<string, unknown>
): Record<string, unknown> | false {
  if (!payload || typeof payload !== "object") return false

  return scrubUmamiPayload(payload)
}

/** Returns true when the browser sends Do Not Track (DNT). */
export function isDntEnabled(): boolean {
  if (typeof window === "undefined") return true
  const nav = typeof navigator !== "undefined" ? navigator : undefined
  const dnt = nav?.doNotTrack ?? window.doNotTrack

  return dnt === "1" || dnt === "yes"
}

/** Returns true when the browser sends Do Not Track (DNT) or Global Privacy Control (GPC). */
export function isPrivacyOptOut(): boolean {
  if (typeof window === "undefined") return true
  const nav = typeof navigator !== "undefined" ? navigator : undefined
  if (nav?.globalPrivacyControl === true) return true

  return isDntEnabled()
}

export type UmamiEventData = Record<string, string | number | boolean>

/**
 * Safely dispatches an event to first-party Umami analytics (`/u`).
 * No-op during SSR, when DNT/GPC opt-out is active, or when `window.umami` is unavailable.
 */
export function trackUmamiEvent(name: string, props?: UmamiEventData): void {
  if (typeof window === "undefined") return
  if (isPrivacyOptOut()) return
  try {
    if (typeof window.umami?.track === "function") {
      const safeProps = props ? scrubUmamiPayload(props) : undefined
      window.umami.track(name, safeProps)
    }
  } catch {
    // Never interrupt user flows on analytics failures.
  }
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
    const safeProps = parsed.data.props
      ? scrubUmamiPayload(parsed.data.props)
      : undefined
    window.umami?.track(parsed.data.name, safeProps)

    return true
  } catch {
    return false
  }
}

/**
 * Safely reports a client error to Umami Error Tracking (`data-errors="true"`).
 * No-op during SSR, when DNT/GPC opt-out is active, or when unavailable.
 */
export function captureUmamiException(error: unknown, feature: string): void {
  if (typeof window === "undefined") return
  if (isPrivacyOptOut()) return
  try {
    if (typeof window.umami?.captureException === "function") {
      const safeError =
        error instanceof Error
          ? new Error(scrubPiiString(error.message))
          : new Error(scrubPiiString(String(error)))
      window.umami.captureException(safeError, {
        tags: { feature: feature.slice(0, 48) },
      })
    }
  } catch {
    // Never interrupt user flows on telemetry failures.
  }
}
