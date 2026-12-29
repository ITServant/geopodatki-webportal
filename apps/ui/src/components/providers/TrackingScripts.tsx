"use client"

import Script from "next/script"
import { useSyncExternalStore } from "react"

import { isPrivacyOptOut } from "@/lib/analytics"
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

/**
 * First-party cookieless Umami analytics (`/u/*`).
 * Loaded by default without consent gate (D9), honoring DNT and GPC signals.
 */
function TrackingScripts() {
  const optedOut = useSyncExternalStore(
    emptySubscribe,
    isPrivacyOptOut,
    () => true
  )
  // Avoid double-loading when layout.tsx already renders the Umami <Script>
  // via NEXT_PUBLIC_UMAMI_WEBSITE_ID.
  const hasPublicUmamiId = Boolean(
    process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID?.trim()
  )
  const umamiWebsiteId = getEnvVar("UMAMI_WEBSITE_ID")

  if (hasPublicUmamiId || optedOut || !umamiWebsiteId) {
    return null
  }

  return (
    <Script
      id="umami-analytics"
      src="/u/script.js"
      data-host-url="/u"
      data-website-id={umamiWebsiteId}
      data-do-not-track="true"
      strategy="afterInteractive"
      defer
    />
  )
}

export default TrackingScripts
