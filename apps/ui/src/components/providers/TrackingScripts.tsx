"use client"

import Script from "next/script"
import { useEffect, useState, useSyncExternalStore } from "react"

import {
  isDntEnabled,
  isPrivacyOptOut,
  UMAMI_BEFORE_SEND_NAME,
  umamiBeforeSend,
} from "@/lib/analytics"
import { type ConsentState, hasBehavioralConsent } from "@/lib/cookie-consent"
import { getEnvVar } from "@/lib/env-vars"
import { isDevelopment } from "@/lib/general-helpers"

export function TrackingScriptWrapper({
  id,
  scriptContent,
  scriptOptions,
  ignoreInDevelopment = true,
}: {
  scriptContent: string
  id: string
  scriptOptions: Exclude<
    React.ComponentProps<typeof Script>,
    "id" | "dangerouslySetInnerHTML"
  >
  ignoreInDevelopment?: boolean
}) {
  if (ignoreInDevelopment && isDevelopment()) {
    return null
  }

  return (
    <Script
      id={id}
      dangerouslySetInnerHTML={{ __html: scriptContent }}
      {...scriptOptions}
    />
  )
}

function noop() {}
const emptySubscribe = () => noop

function subscribeConsent(callback: () => void): () => void {
  const handler = () => callback()
  window.addEventListener("cookie-consent-changed", handler)

  return () => window.removeEventListener("cookie-consent-changed", handler)
}

/**
 * First-party cookieless Umami analytics (`/u/*`) with:
 * - Strict DNT opt-out always respected; GPC respected unless user explicitly opts in
 * - Real-user Core Web Vitals (`data-performance="true"`)
 * - JS Error Tracking (`data-errors="true"`)
 * - Anonymizing `beforeSend` hook (`gpUmamiBeforeSend` + `umamiConfig.beforeSend`)
 * - Heatmaps & Session Replays (`/u/recorder.js`) strictly gated behind
 *   explicit `behavioral` consent === true AND `window.umami` ready.
 */
function TrackingScripts({
  umamiWebsiteId: propWebsiteId,
}: {
  readonly umamiWebsiteId?: string
}) {
  const dntEnabled = useSyncExternalStore(
    emptySubscribe,
    isDntEnabled,
    () => true
  )
  const optedOut = useSyncExternalStore(
    emptySubscribe,
    isPrivacyOptOut,
    () => true
  )
  const behavioralConsent = useSyncExternalStore(
    subscribeConsent,
    hasBehavioralConsent,
    () => false
  )
  const [umamiReady, setUmamiReady] = useState(false)

  const umamiWebsiteId =
    propWebsiteId?.trim() ||
    process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID?.trim() ||
    getEnvVar("UMAMI_WEBSITE_ID")?.trim() ||
    ""

  useEffect(() => {
    if (typeof window === "undefined") return
    window[UMAMI_BEFORE_SEND_NAME] = umamiBeforeSend
    Object.assign(window, {
      umamiConfig: {
        ...window.umamiConfig,
        beforeSend: umamiBeforeSend,
      },
    })

    const onConsentChanged = (event: Event) => {
      const detail = (event as CustomEvent<ConsentState>).detail
      if (detail && !detail.behavioral) {
        document.getElementById("umami-recorder")?.remove()
      }
    }
    window.addEventListener("cookie-consent-changed", onConsentChanged)

    if (typeof window.umami?.track === "function") {
      queueMicrotask(() => setUmamiReady(true))
    }

    return () => {
      window.removeEventListener("cookie-consent-changed", onConsentChanged)
    }
  }, [])

  // Explicit opt-in (`behavioral === true`) overrides default browser GPC (e.g. Brave),
  // while always respecting explicit Do Not Track (DNT).
  if (!umamiWebsiteId || dntEnabled || (optedOut && !behavioralConsent)) {
    return null
  }

  return (
    <>
      <Script
        id="umami-analytics"
        src="/u/script.js"
        data-host-url="/u"
        data-website-id={umamiWebsiteId}
        data-do-not-track="true"
        data-performance="true"
        data-errors="true"
        data-before-send={UMAMI_BEFORE_SEND_NAME}
        strategy="afterInteractive"
        onLoad={() => setUmamiReady(true)}
        onReady={() => setUmamiReady(true)}
      />
      {behavioralConsent && umamiReady ? (
        <Script
          id="umami-recorder"
          src="/u/recorder.js"
          data-host-url="/u"
          data-website-id={umamiWebsiteId}
          strategy="afterInteractive"
        />
      ) : null}
    </>
  )
}

export default TrackingScripts
