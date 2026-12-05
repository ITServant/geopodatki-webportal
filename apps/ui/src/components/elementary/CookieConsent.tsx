"use client"

import { useCallback, useEffect, useState } from "react"

import {
  DEFAULT_CONSENT,
  type ConsentState,
  getConsent,
  hasConsented,
  setConsent,
} from "@/lib/cookie-consent"

type ConsentCategoryKey = "essential" | "analytics" | "marketing"

/** Category configuration for the consent UI. */
const CATEGORIES: {
  disabled?: boolean
  description: string
  key: ConsentCategoryKey
  label: string
}[] = [
  {
    key: "essential",
    label: "Essential",
    description:
      "Required for the site to function — session, security, and locale preferences.",
    disabled: true,
  },
  {
    key: "analytics",
    label: "Analytics",
    description:
      "Help us improve by collecting anonymous usage data and error reports.",
  },
  {
    key: "marketing",
    label: "Marketing",
    description:
      "Used to deliver relevant advertisements and measure campaign effectiveness.",
  },
]

type ViewState = "banner" | "details" | "hidden"

export function CookieConsent() {
  const [view, setView] = useState<ViewState>("hidden")
  const [preferences, setPreferences] = useState<ConsentState>(DEFAULT_CONSENT)

  useEffect(() => {
    const handleOpen = () => {
      setPreferences(getConsent() ?? DEFAULT_CONSENT)
      setView("details")
    }

    window.addEventListener("open-cookie-consent", handleOpen)

    if (hasConsented()) {
      return () => window.removeEventListener("open-cookie-consent", handleOpen)
    }

    // Defer show for smooth UX
    const timer = setTimeout(() => setView("banner"), 400)

    return () => {
      clearTimeout(timer)
      window.removeEventListener("open-cookie-consent", handleOpen)
    }
  }, [])

  const togglePreference = useCallback((key: ConsentCategoryKey) => {
    if (key === "essential") return
    setPreferences((prev) => ({
      ...prev,
      analytics: key === "analytics" ? !prev.analytics : prev.analytics,
      marketing: key === "marketing" ? !prev.marketing : prev.marketing,
    }))
  }, [])

  const acceptAll = useCallback(() => {
    setConsent({ essential: true, analytics: true, marketing: true })
    setView("hidden")
  }, [])

  const acceptSelected = useCallback(() => {
    setConsent(preferences)
    setView("hidden")
  }, [preferences])

  // eslint-disable-next-line unicorn/no-declarations-before-early-exit -- hooks must precede early return
  const rejectOptional = useCallback(() => {
    setConsent(DEFAULT_CONSENT)
    setView("hidden")
  }, [])

  if (view === "hidden") return null

  return (
    <div
      className="fixed inset-x-0 bottom-0 z-[100] p-4 sm:p-6"
      role="dialog"
      aria-labelledby="cookie-consent-title"
      aria-describedby="cookie-consent-description"
    >
      <div className="mx-auto max-w-2xl rounded-2xl border border-white/15 bg-white/[0.06] p-5 shadow-[0_8px_32px_rgba(0,0,0,0.3)] backdrop-blur-xl sm:p-6">
        {view === "banner" && (
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex-1">
              <h3
                id="cookie-consent-title"
                className="text-sm font-semibold text-white"
              >
                Cookie Preferences
              </h3>
              <p
                id="cookie-consent-description"
                className="mt-1 text-xs leading-relaxed text-white/60"
              >
                We use cookies to ensure basic functionality and to analyze
                traffic. You can choose which categories to allow.
              </p>
            </div>
            <div className="flex shrink-0 gap-2">
              <button
                onClick={rejectOptional}
                className="rounded-lg border border-white/10 px-3 py-1.5 text-xs font-medium text-white/70 transition hover:bg-white/5"
                type="button"
              >
                Reject All
              </button>
              <button
                onClick={acceptAll}
                className="bg-brand text-brand-foreground hover:bg-brand/80 rounded-lg px-3 py-1.5 text-xs font-medium transition"
                type="button"
              >
                Accept All
              </button>
              <button
                onClick={() => setView("details")}
                className="rounded-lg border border-white/10 px-3 py-1.5 text-xs font-medium text-white/70 transition hover:bg-white/5"
                type="button"
              >
                Customize
              </button>
            </div>
          </div>
        )}

        {view === "details" && (
          <div>
            <h3
              id="cookie-consent-title"
              className="text-sm font-semibold text-white"
            >
              Customize Consent
            </h3>
            <p
              id="cookie-consent-description"
              className="mt-1 text-xs leading-relaxed text-white/60"
            >
              Choose which cookie categories you want to allow. Essential
              cookies cannot be disabled.
            </p>

            <div className="mt-4 space-y-3">
              {CATEGORIES.map((cat) => {
                const isDisabled = cat.disabled === true
                const isChecked = preferences[cat.key]

                return (
                  <div
                    key={cat.key}
                    className="flex items-start gap-3 rounded-xl border border-white/8 bg-white/[0.03] p-3"
                  >
                    <div className="flex-1">
                      <label
                        htmlFor={`consent-${cat.key}`}
                        className="text-sm font-medium text-white"
                      >
                        {cat.label}
                        {isDisabled && (
                          <span className="text-brand/70 ml-1 text-xs">
                            (required)
                          </span>
                        )}
                      </label>
                      <p className="mt-0.5 text-xs leading-relaxed text-white/50">
                        {cat.description}
                      </p>
                    </div>
                    <label className="relative mt-0.5 inline-flex cursor-pointer items-center">
                      <input
                        id={`consent-${cat.key}`}
                        type="checkbox"
                        checked={isChecked}
                        disabled={isDisabled}
                        onChange={() => togglePreference(cat.key)}
                        className="peer sr-only"
                      />
                      <div
                        className={`h-5 w-9 rounded-full transition ${
                          isDisabled
                            ? "bg-brand/30 cursor-not-allowed"
                            : isChecked
                              ? "bg-brand"
                              : "bg-white/15"
                        } after:absolute after:start-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:transition-all peer-checked:after:translate-x-[calc(100%-0.125rem)]`}
                      />
                    </label>
                  </div>
                )
              })}
            </div>

            <div className="mt-5 flex gap-2">
              <button
                onClick={() => setView("banner")}
                className="rounded-lg border border-white/10 px-3 py-1.5 text-xs font-medium text-white/70 transition hover:bg-white/5"
                type="button"
              >
                Back
              </button>
              <div className="flex-1" />
              <button
                onClick={acceptSelected}
                className="bg-brand text-brand-foreground hover:bg-brand/80 rounded-lg px-3 py-1.5 text-xs font-medium transition"
                type="button"
              >
                Save Preferences
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
