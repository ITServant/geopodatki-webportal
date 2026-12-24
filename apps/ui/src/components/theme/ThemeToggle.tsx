"use client"

import { Moon, Sun } from "lucide-react"
import { useSyncExternalStore } from "react"

type Theme = "light" | "dark"

const THEME_EVENT = "gp-theme-change"
const THEME_KEY = "gp-theme"

function readPersistedTheme(): Theme {
  try {
    const stored = localStorage.getItem(THEME_KEY)
    if (stored === "dark" || stored === "light") return stored
  } catch {
    // ignore storage errors in private browsing
  }
  try {
    const match = document.cookie.match(
      /(?:^|;\s*)gp-theme=(dark|light)(?:;|$)/
    )
    if (match?.[1] === "dark" || match?.[1] === "light") return match[1]
  } catch {
    // ignore cookie errors
  }

  if (document.documentElement.dataset.theme === "dark") return "dark"
  if (document.documentElement.dataset.theme === "light") return "light"

  try {
    return window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light"
  } catch {
    return "light"
  }
}

function writePersistedTheme(next: Theme): void {
  document.documentElement.dataset.theme = next
  document.documentElement.classList.toggle("dark", next === "dark")
  try {
    localStorage.setItem(THEME_KEY, next)
  } catch {
    // ignore storage errors in private browsing
  }
  try {
    document.cookie = `${THEME_KEY}=${next}; Path=/; Max-Age=31536000; SameSite=Lax`
  } catch {
    // ignore cookie errors
  }
}

function subscribe(callback: () => void): () => void {
  const onSync = () => {
    const resolved = readPersistedTheme()
    if (document.documentElement.dataset.theme !== resolved) {
      document.documentElement.dataset.theme = resolved
    }
    callback()
  }
  window.addEventListener(THEME_EVENT, callback)
  window.addEventListener("storage", onSync)
  window.addEventListener("pageshow", onSync)

  return () => {
    window.removeEventListener(THEME_EVENT, callback)
    window.removeEventListener("storage", onSync)
    window.removeEventListener("pageshow", onSync)
  }
}

function getSnapshot(): Theme {
  return readPersistedTheme()
}

function getServerSnapshot(): Theme {
  return "light"
}

export function ThemeToggle() {
  const theme = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)

  function toggleTheme() {
    const next: Theme = theme === "dark" ? "light" : "dark"
    writePersistedTheme(next)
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
