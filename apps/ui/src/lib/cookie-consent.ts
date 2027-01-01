/**
 * Cookie consent types and helpers (P0-015 / F27 Architecture, ZEKom-2 / IP-RS).
 *
 * For browser UI rendering and fast-path script gating, a non-sensitive mirror cookie
 * ("<slug>_consent_client") is maintained alongside legacy compatibility.
 */

export type ConsentState = {
  essential: true // always on — session, CSRF, locale
  analytics: boolean // optional analytics scripts
  behavioral: boolean // heatmaps & session replays (Umami recorder.js)
  marketing: boolean // ads, retargeting, CAPI egress
  version?: string
  timestamp?: string
  policyVersion?: string
  updatedAt?: string
}

export const CONSENT_POLICY_VERSION = "2.0"

const APP_SLUG = (process.env.NEXT_PUBLIC_APP_SLUG ?? "app")
  .toLowerCase()
  .replaceAll(/[^a-z0-9-]/g, "-")

export const SECURE_CONSENT_COOKIE_NAME = `__Secure-${APP_SLUG}-consent`
export const CLIENT_MIRROR_COOKIE_NAME = `${APP_SLUG}_consent_client`
export const CONSENT_COOKIE_NAME = "cookie-consent" // legacy fallback
const CONSENT_COOKIE_MAX_AGE = 365 * 24 * 60 * 60 // 1 year

export const DEFAULT_CONSENT: ConsentState = {
  essential: true,
  analytics: false,
  behavioral: false,
  marketing: false,
}

function normalizeConsent(parsed: Partial<ConsentState>): ConsentState {
  return {
    essential: true,
    analytics: Boolean(parsed.analytics),
    behavioral: Boolean(parsed.behavioral),
    marketing: Boolean(parsed.marketing),
    version: parsed.version ?? parsed.policyVersion,
    timestamp: parsed.timestamp ?? parsed.updatedAt,
    policyVersion: parsed.policyVersion ?? parsed.version,
    updatedAt: parsed.updatedAt ?? parsed.timestamp,
  }
}

/** Read consent from the client mirror cookie (or legacy cookie fallback). Returns null if none found. */
export function getConsent(): ConsentState | null {
  if (typeof document === "undefined") return null

  // 1. Try reading client mirror cookie
  const mirrorMatch = document.cookie.match(
    new RegExp(String.raw`(?:^|;\s*)${CLIENT_MIRROR_COOKIE_NAME}=([^;]*)`)
  )
  if (mirrorMatch?.[1]) {
    try {
      const parsed = JSON.parse(
        decodeURIComponent(mirrorMatch[1])
      ) as Partial<ConsentState>

      return normalizeConsent(parsed)
    } catch {
      // fallback to legacy
    }
  }

  // 2. Legacy fallback
  const match = document.cookie.match(
    new RegExp(String.raw`(?:^|;\s*)${CONSENT_COOKIE_NAME}=([^;]*)`)
  )
  if (!match?.[1]) return null

  try {
    const parsed = JSON.parse(
      decodeURIComponent(match[1])
    ) as Partial<ConsentState>

    return normalizeConsent(parsed)
  } catch {
    return null
  }
}

/** Returns true only when the user explicitly opted into behavioral analytics (heatmaps/replays). */
export function hasBehavioralConsent(): boolean {
  return getConsent()?.behavioral === true
}

/** Store consent mirror in client cookie and dispatch custom event for listeners. */
export function setConsent(state: ConsentState): void {
  if (typeof document === "undefined") return

  const now = new Date()
  const iso = state.timestamp ?? state.updatedAt ?? now.toISOString()
  const version = state.version ?? state.policyVersion ?? CONSENT_POLICY_VERSION
  const enriched: ConsentState = {
    essential: true,
    analytics: Boolean(state.analytics),
    behavioral: Boolean(state.behavioral),
    marketing: Boolean(state.marketing),
    version,
    timestamp: iso,
    policyVersion: version,
    updatedAt: iso,
  }

  const value = encodeURIComponent(JSON.stringify(enriched))
  // eslint-disable-next-line unicorn/no-document-cookie -- standard browser cookie API
  document.cookie = `${CLIENT_MIRROR_COOKIE_NAME}=${value}; path=/; max-age=${CONSENT_COOKIE_MAX_AGE}; SameSite=Lax`
  // eslint-disable-next-line unicorn/no-document-cookie -- legacy compatibility mirror
  document.cookie = `${CONSENT_COOKIE_NAME}=${value}; path=/; max-age=${CONSENT_COOKIE_MAX_AGE}; SameSite=Lax`

  // Notify tracking scripts (e.g. Umami recorder.js) about consent change
  window.dispatchEvent(
    new CustomEvent<ConsentState>("cookie-consent-changed", {
      detail: enriched,
    })
  )
}

/** Re-open the cookie consent preferences panel from footer/settings links. */
export function openCookieSettings(): void {
  if (typeof window === "undefined") return
  window.dispatchEvent(new Event("open-cookie-consent"))
}

/** Remove consent cookies (e.g. to reset/withdraw). */
export function resetConsent(): void {
  if (typeof document === "undefined") return
  // eslint-disable-next-line unicorn/no-document-cookie -- standard browser cookie API
  document.cookie = `${CLIENT_MIRROR_COOKIE_NAME}=; path=/; max-age=0`
  // eslint-disable-next-line unicorn/no-document-cookie -- legacy compatibility mirror
  document.cookie = `${CONSENT_COOKIE_NAME}=; path=/; max-age=0`
}

/** Whether the user has made a consent decision (cookie exists). */
export function hasConsented(): boolean {
  return getConsent() !== null
}
