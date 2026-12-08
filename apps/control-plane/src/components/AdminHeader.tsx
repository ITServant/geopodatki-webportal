"use client"

import { PwaInstallAction } from "@itservant/mod-admin-ui/shell"
import Link from "next/link"
import { useSyncExternalStore } from "react"

type Theme = "light" | "dark"

const THEME_EVENT = "gp-theme-change"

function subscribe(callback: () => void): () => void {
  window.addEventListener(THEME_EVENT, callback)

  return () => window.removeEventListener(THEME_EVENT, callback)
}

function getSnapshot(): Theme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light"
}

function getServerSnapshot(): Theme {
  return "dark"
}

function GeopodatkiDatumMark({ size = 18 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M 20.42 13.18 A 8.5 8.5 0 1 1 10.82 3.58"
        stroke="currentColor"
        strokeWidth={2.8}
        strokeLinecap="butt"
      />
      <path
        d="M 13.18 3.58 A 8.5 8.5 0 0 1 20.42 10.82"
        stroke="var(--gp-accent)"
        strokeWidth={2.8}
        strokeLinecap="butt"
      />
      <circle cx="12" cy="12" r={2.5} fill="var(--gp-accent)" />
    </svg>
  )
}

export function AdminHeader() {
  const theme = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)

  const toggleTheme = () => {
    const next: Theme = theme === "dark" ? "light" : "dark"
    document.documentElement.dataset.theme = next
    document.documentElement.classList.toggle("dark", next === "dark")
    try {
      localStorage.setItem("gp-admin-theme", next)
    } catch {
      // Ignore storage errors in private browsing
    }
    window.dispatchEvent(new Event(THEME_EVENT))
  }

  const label =
    theme === "dark"
      ? "Preklopite na svetli način"
      : "Preklopite na temni način"

  return (
    <header className="sticky top-0 z-40 h-14 w-full border-b border-[var(--gp-border)] bg-[var(--gp-nav-bg)] backdrop-blur-md">
      <div className="mx-auto flex h-full w-full max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <div className="flex shrink-0 items-center gap-2.5">
          <Link href="/" className="inline-flex shrink-0 items-center">
            <span
              className="inline-flex items-baseline font-sans text-[24px] leading-none font-extrabold tracking-tight text-[var(--gp-ink)] select-none"
              aria-label="geopodatki"
            >
              <span>ge</span>
              <span
                className="inline-flex translate-y-[0.09em] items-center text-[var(--gp-ink)]"
                style={{ marginLeft: "-0.015em", marginRight: "-0.045em" }}
              >
                <GeopodatkiDatumMark size={18} />
              </span>
              <span>podatki</span>
            </span>
          </Link>
          <span className="rounded-full border border-[var(--gp-border)] bg-[var(--gp-surface-muted)] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--gp-ink-muted)]">
            Nadzorna plošča
          </span>
        </div>

        <div className="flex items-center gap-2">
          <PwaInstallAction
            variant="compact"
            labels={{
              compactLabel: "Namesti aplikacijo",
              compactTitle: "Namestite geopodatki Admin kot PWA",
              installButtonLabel: "Namesti aplikacijo",
            }}
          />
          <a
            href="https://geopodatki.si"
            className="hidden rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-3 py-1.5 text-xs font-medium text-[var(--gp-ink-muted)] transition hover:border-[var(--gp-accent)] hover:text-[var(--gp-ink)] sm:inline-flex"
          >
            Javni portal
          </a>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={label}
            title={label}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-surface)] text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gp-accent)]"
          >
            {theme === "dark" ? (
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
              </svg>
            ) : (
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
              </svg>
            )}
          </button>
        </div>
      </div>
    </header>
  )
}
