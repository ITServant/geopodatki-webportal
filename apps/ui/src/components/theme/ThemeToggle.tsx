"use client"

import { Moon, Sun } from "lucide-react"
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
  return "light"
}

export function ThemeToggle() {
  const theme = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)

  function toggleTheme() {
    const next: Theme = theme === "dark" ? "light" : "dark"
    document.documentElement.dataset.theme = next
    try {
      localStorage.setItem("gp-theme", next)
    } catch {
      // ignore storage errors in private browsing
    }
    window.dispatchEvent(new Event(THEME_EVENT))
  }

  const label =
    theme === "dark"
      ? "Preklopite na svetli način"
      : "Preklopite na temni način"

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={label}
      title={label}
      className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-surface)] text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gp-accent)]"
    >
      {theme === "dark" ? (
        <Sun className="h-4 w-4" aria-hidden="true" />
      ) : (
        <Moon className="h-4 w-4" aria-hidden="true" />
      )}
    </button>
  )
}
