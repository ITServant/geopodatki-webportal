"use client"

import Script from "next/script"
import { useEffect, useState } from "react"

import { getConsent } from "@/lib/cookie-consent"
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

/**
 * Tracking scripts that require analytics consent.
 * Renders nothing until the user has opted into analytics cookies.
 */
function TrackingScripts() {
  const [analyticsAllowed, setAnalyticsAllowed] = useState(false)

  useEffect(() => {
    const check = () => {
      const consent = getConsent()
      setAnalyticsAllowed(consent?.analytics ?? false)
    }

    check()
    window.addEventListener("cookie-consent-changed", check)

    return () => window.removeEventListener("cookie-consent-changed", check)
  }, [])

  const umamiWebsiteId = getEnvVar("UMAMI_WEBSITE_ID")

  if (!analyticsAllowed || !umamiWebsiteId) {
    return null
  }

  return (
    <Script
      id="umami-analytics"
      src="/u/script.js"
      data-host-url="/u"
      data-website-id={umamiWebsiteId}
      strategy="afterInteractive"
      defer
    />
  )
}

export default TrackingScripts
