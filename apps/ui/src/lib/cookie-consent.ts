/**
 * Cookie consent types and helpers (P0-015 / F27 Architecture).
 *
 * Migration Note:
 * Authoritative consent is server-issued, HMAC-signed, HttpOnly (__Secure-<slug>-consent),
 * bound to an immutable DB audit row (mod_consent.consent_audit).
 *
 * For browser UI rendering and fast-path script gating, a non-sensitive mirror cookie
 * ("<slug>_consent_client") is maintained alongside legacy compatibility.
 */

export type ConsentState = {
  essential: true // always on — session, CSRF, locale
  analytics: boolean // tracking scripts, analytics
  marketing: boolean // ads, retargeting, CAPI egress
  policyVersion?: string
  updatedAt?: string
}

export const CONSENT_POLICY_VERSION = "1.0"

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
  marketing: false,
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

      return {
        essential: true,
        analytics: Boolean(parsed.analytics),
        marketing: Boolean(parsed.marketing),
      }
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
    return JSON.parse(decodeURIComponent(match[1])) as ConsentState
  } catch {
    return null
  }
}

/** Store consent mirror in client cookie and dispatch custom event for listeners. */
export function setConsent(state: ConsentState): void {
  if (typeof document === "undefined") return

  const now = new Date()
  const enriched: ConsentState = {
    essential: true,
    analytics: Boolean(state.analytics),
    marketing: Boolean(state.marketing),
    policyVersion: state.policyVersion ?? CONSENT_POLICY_VERSION,
    updatedAt: state.updatedAt ?? now.toISOString(),
  }

  const value = encodeURIComponent(JSON.stringify(enriched))
  // eslint-disable-next-line unicorn/no-document-cookie -- standard browser cookie API
  document.cookie = `${CLIENT_MIRROR_COOKIE_NAME}=${value}; path=/; max-age=${CONSENT_COOKIE_MAX_AGE}; SameSite=Lax`
  // eslint-disable-next-line unicorn/no-document-cookie -- legacy compatibility mirror
  document.cookie = `${CONSENT_COOKIE_NAME}=${value}; path=/; max-age=${CONSENT_COOKIE_MAX_AGE}; SameSite=Lax`

  // Notify other components (Sentry, tracking scripts) about consent change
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
