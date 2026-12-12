"use client"

import { PwaInstallAction } from "@itservant/mod-admin-ui/shell"
import Link from "next/link"
import { useState, useSyncExternalStore } from "react"

import { authClient } from "@/lib/auth-client"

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

export function AdminHeader({
  paymentMode,
  umamiBaseUrl,
  showOperatorActions = false,
}: {
  paymentMode?: "live" | "test"
  umamiBaseUrl?: string
  showOperatorActions?: boolean
}) {
  const theme = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
  const [passkeyMsg, setPasskeyMsg] = useState<string | null>(null)
  const [addingPasskey, setAddingPasskey] = useState(false)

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

  const handleAddPasskey = async () => {
    setPasskeyMsg(null)
    setAddingPasskey(true)
    try {
      const res = await authClient.passkey.addPasskey({
        name: "geopodatki-admin",
      })
      if (res?.error) {
        const msg = res.error.message ?? ""
        if (/domain|origin|rpId/i.test(msg)) {
          setPasskeyMsg(
            "Ključ Passkey mora biti ustvarjen na isti domeni (admin.geopodatki.si ali localhost)."
          )
        } else {
          setPasskeyMsg(msg || "Dodajanje ključa (Passkey) ni uspelo.")
        }

        return
      }
      setPasskeyMsg("Ključ (Passkey) je uspešno dodan.")
    } catch (err) {
      setPasskeyMsg(
        err instanceof Error
          ? err.message
          : "Dodajanje ključa (Passkey) ni uspelo."
      )
    } finally {
      setAddingPasskey(false)
    }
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
          <span className="hidden rounded-full border border-[var(--gp-border)] bg-[var(--gp-surface-muted)] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--gp-ink-muted)] sm:inline-flex">
            Nadzorna plošča
          </span>
          {paymentMode ? (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold ${
                paymentMode === "live"
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                  : "border-amber-500/30 bg-amber-500/10 text-amber-300"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  paymentMode === "live" ? "bg-emerald-400" : "bg-amber-400"
                }`}
              />
              {paymentMode === "live"
                ? "PRODUKCIJA"
                : "TESTNI NAČIN (Stripe Sandbox)"}
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          {showOperatorActions ? (
            <button
              type="button"
              disabled={addingPasskey}
              onClick={() => void handleAddPasskey()}
              title="Registrirajte nov ključ Passkey za prijavo operaterja"
              className="hidden rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--gp-ink-muted)] transition hover:border-[var(--gp-accent)] hover:text-[var(--gp-ink)] disabled:opacity-50 md:inline-flex"
            >
              {addingPasskey ? "Dodajanje..." : "Dodaj ključ (Passkey)"}
            </button>
          ) : null}
          {umamiBaseUrl ? (
            <a
              href={umamiBaseUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="hidden rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--gp-ink-muted)] transition hover:border-[var(--gp-accent)] hover:text-[var(--gp-ink)] sm:inline-flex"
            >
              Umami ↗
            </a>
          ) : null}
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
            target="_blank"
            rel="noopener noreferrer"
            className="hidden rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-3 py-1.5 text-xs font-medium text-[var(--gp-ink-muted)] transition hover:border-[var(--gp-accent)] hover:text-[var(--gp-ink)] lg:inline-flex"
          >
            Javni portal ↗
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
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            )}
          </button>
        </div>
      </div>
      {passkeyMsg ? (
        <div className="border-b border-[var(--gp-border)] bg-[var(--gp-surface)] px-4 py-1.5 text-center font-mono text-xs text-[var(--gp-ink)]">
          {passkeyMsg}
        </div>
      ) : null}
    </header>
  )
}
