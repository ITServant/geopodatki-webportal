"use client"

import { useCallback, useEffect, useState } from "react"

import {
  DEFAULT_CONSENT,
  type ConsentState,
  getConsent,
  setConsent,
} from "@/lib/cookie-consent"

type ConsentCategoryKey = "essential" | "analytics" | "behavioral" | "marketing"

/** Category configuration for the ZEKom-2 / IP-RS consent UI. */
const CATEGORIES: {
  disabled?: boolean
  description: string
  key: ConsentCategoryKey
  label: string
}[] = [
  {
    key: "essential",
    label: "Nujni",
    description:
      "Potrebni za osnovno delovanje spletnega mesta, varnost in shranjevanje nastavitev.",
    disabled: true,
  },
  {
    key: "behavioral",
    label: "Toplotni zemljevidi in posnetki sej",
    description:
      "Anonimizirano snemanje klikov, pomikanja in sej prek lastnega strežnika Umami (občutljiva polja so zakrita).",
  },
  {
    key: "analytics",
    label: "Analitični",
    description:
      "Dodatne statistične funkcije za izboljševanje delovanja storitve.",
  },
  {
    key: "marketing",
    label: "Trženjski",
    description:
      "Namenjeni merjenju uspešnosti obvestil in prilagojenim prikazom.",
  },
]

type ViewState = "banner" | "details" | "hidden"

export function CookieSettingsButton() {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event("open-cookie-consent"))}
      className="inline-flex items-center justify-center rounded-xl bg-[var(--gp-accent-strong)] px-4 py-2.5 text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)]"
    >
      Spremeni nastavitve piškotkov
    </button>
  )
}

export function FooterCookieSettingsLink() {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event("open-cookie-consent"))}
      className="font-medium underline-offset-4 transition hover:text-[var(--gp-accent)] hover:underline"
    >
      Nastavitve piškotkov
    </button>
  )
}

export function CookieConsent() {
  const [view, setView] = useState<ViewState>("hidden")
  const [preferences, setPreferences] = useState<ConsentState>(DEFAULT_CONSENT)

  useEffect(() => {
    const handleOpen = () => {
      setPreferences(getConsent() ?? DEFAULT_CONSENT)
      setView("details")
    }

    window.addEventListener("open-cookie-consent", handleOpen)

    if (getConsent() === null) {
      queueMicrotask(() => setView("banner"))
    }

    return () => window.removeEventListener("open-cookie-consent", handleOpen)
  }, [])

  const togglePreference = useCallback((key: ConsentCategoryKey) => {
    if (key === "essential") return
    setPreferences((prev) => ({
      ...prev,
      analytics: key === "analytics" ? !prev.analytics : prev.analytics,
      behavioral: key === "behavioral" ? !prev.behavioral : prev.behavioral,
      marketing: key === "marketing" ? !prev.marketing : prev.marketing,
    }))
  }, [])

  const acceptAll = useCallback(() => {
    setConsent({
      essential: true,
      analytics: true,
      behavioral: true,
      marketing: true,
    })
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
      className="pointer-events-none fixed inset-x-0 bottom-0 z-[100] p-4 sm:p-6"
      role="dialog"
      aria-labelledby="cookie-consent-title"
      aria-describedby="cookie-consent-description"
    >
      <div className="pointer-events-auto mx-auto max-w-2xl rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5 text-[var(--gp-ink)] shadow-lg sm:p-6">
        {view === "banner" && (
          <div className="flex flex-col gap-4">
            <div>
              <h3
                id="cookie-consent-title"
                className="text-sm font-semibold text-[var(--gp-ink)]"
              >
                Piškotki in zasebnost
              </h3>
              <p
                id="cookie-consent-description"
                className="mt-1 text-xs leading-relaxed text-[var(--gp-ink-muted)]"
              >
                Osnovna brezpiškotkovna statistika deluje lokalno v EU brez
                piškotkov. Za toplotne zemljevide in anonimizirane posnetke sej
                potrebujemo vaše izrecno soglasje (ZEKom-2). Izbiro lahko
                kadarkoli spremenite v nogi strani.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <button
                onClick={acceptAll}
                className="rounded-lg border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-3 py-2 text-xs font-semibold text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)]"
                type="button"
              >
                Sprejmi vse
              </button>
              <button
                onClick={rejectOptional}
                className="rounded-lg border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-3 py-2 text-xs font-semibold text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)]"
                type="button"
              >
                Zavrni nenujne
              </button>
              <button
                onClick={() => {
                  setPreferences(getConsent() ?? DEFAULT_CONSENT)
                  setView("details")
                }}
                className="rounded-lg border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-3 py-2 text-xs font-semibold text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)]"
                type="button"
              >
                Nastavitve
              </button>
            </div>
          </div>
        )}

        {view === "details" && (
          <div>
            <h3
              id="cookie-consent-title"
              className="text-sm font-semibold text-[var(--gp-ink)]"
            >
              Nastavitve piškotkov in zasebnosti
            </h3>
            <p
              id="cookie-consent-description"
              className="mt-1 text-xs leading-relaxed text-[var(--gp-ink-muted)]"
            >
              Izberite, katere nenujne kategorije želite dovoliti. Nujnih
              piškotkov ni mogoče izklopiti.
            </p>

            <div className="mt-4 space-y-3">
              {CATEGORIES.map((cat) => {
                const isDisabled = cat.disabled === true
                const isChecked = preferences[cat.key]

                return (
                  <div
                    key={cat.key}
                    className="flex items-start gap-3 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-3"
                  >
                    <div className="flex-1">
                      <label
                        htmlFor={`consent-${cat.key}`}
                        className="text-sm font-medium text-[var(--gp-ink)]"
                      >
                        {cat.label}
                        {isDisabled && (
                          <span className="ml-1.5 text-xs text-[var(--gp-ink-muted)]">
                            (obvezno)
                          </span>
                        )}
                      </label>
                      <p className="mt-0.5 text-xs leading-relaxed text-[var(--gp-ink-muted)]">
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
                        className={`h-5 w-9 rounded-full transition after:absolute after:start-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-[var(--gp-surface)] after:transition-all peer-checked:after:translate-x-[calc(100%-0.125rem)] ${
                          isDisabled
                            ? "cursor-not-allowed bg-[var(--gp-line-control)] opacity-60"
                            : isChecked
                              ? "bg-[var(--gp-accent-strong)]"
                              : "bg-[var(--gp-line-control)]"
                        }`}
                      />
                    </label>
                  </div>
                )
              })}
            </div>

            <div className="mt-5 flex flex-wrap gap-2">
              <button
                onClick={() => setView("banner")}
                className="rounded-lg border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-3 py-2 text-xs font-semibold text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)]"
                type="button"
              >
                Nazaj
              </button>
              <div className="flex-1" />
              <button
                onClick={rejectOptional}
                className="rounded-lg border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-3 py-2 text-xs font-semibold text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)]"
                type="button"
              >
                Zavrni nenujne
              </button>
              <button
                onClick={acceptSelected}
                className="rounded-lg border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-3 py-2 text-xs font-semibold text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)]"
                type="button"
              >
                Shrani nastavitve
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
