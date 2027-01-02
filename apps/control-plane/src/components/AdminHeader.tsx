"use client"

import { PwaInstallAction } from "@itservant/mod-admin-ui/shell"
import Link from "next/link"
import { useEffect, useRef, useState, useSyncExternalStore } from "react"

import { authClient } from "@/lib/auth-client"

export type OpsModeFilter = "live" | "test" | "all"
type Theme = "light" | "dark"

const THEME_EVENT = "gp-theme-change"

function subscribe(callback: () => void): () => void {
  window.addEventListener(THEME_EVENT, callback)

  return () => window.removeEventListener(THEME_EVENT, callback)
}

function getSnapshot(): Theme {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark"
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
        stroke="var(--cp-accent)"
        strokeWidth={2.8}
        strokeLinecap="butt"
      />
      <circle cx="12" cy="12" r={2.5} fill="var(--cp-accent)" />
    </svg>
  )
}

export function AdminHeader({
  sectionLabel = "Nadzorna plošča",
  paymentMode,
  umamiBaseUrl,
  showOperatorActions = false,
  opsMode,
  onOpsModeChange,
  onToggleMobileMenu,
  onToggleSidebarCollapse,
  sidebarCollapsed = false,
}: {
  sectionLabel?: string
  paymentMode?: "live" | "test"
  umamiBaseUrl?: string
  showOperatorActions?: boolean
  opsMode?: OpsModeFilter
  onOpsModeChange?: (mode: OpsModeFilter) => void
  onToggleMobileMenu?: () => void
  onToggleSidebarCollapse?: () => void
  sidebarCollapsed?: boolean
}) {
  const theme = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
  const [passkeyMsg, setPasskeyMsg] = useState<string | null>(null)
  const [addingPasskey, setAddingPasskey] = useState(false)
  const [modeMenuOpen, setModeMenuOpen] = useState(false)
  const modeMenuRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!modeMenuOpen) return
    const handlePointerDown = (event: MouseEvent) => {
      if (
        modeMenuRef.current &&
        !modeMenuRef.current.contains(event.target as Node)
      ) {
        setModeMenuOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setModeMenuOpen(false)
    }
    document.addEventListener("mousedown", handlePointerDown)
    document.addEventListener("keydown", handleKeyDown)

    return () => {
      document.removeEventListener("mousedown", handlePointerDown)
      document.removeEventListener("keydown", handleKeyDown)
    }
  }, [modeMenuOpen])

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
    <header className="sticky top-0 z-40 h-16 w-full border-b border-[var(--cp-border)] bg-[var(--cp-nav-bg)] backdrop-blur-md">
      <div className="mx-auto flex h-full w-full max-w-[1720px] items-center justify-between gap-3 px-4 sm:px-6">
        <div className="flex min-w-0 shrink-0 items-center gap-2.5">
          {onToggleMobileMenu ? (
            <button
              type="button"
              onClick={onToggleMobileMenu}
              aria-label="Odpri navigacijski meni"
              className="cp-btn-sm cp-btn-secondary px-2.5 lg:hidden"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
          ) : null}
          {onToggleSidebarCollapse ? (
            <button
              type="button"
              onClick={onToggleSidebarCollapse}
              aria-label={
                sidebarCollapsed
                  ? "Razširi stranski meni"
                  : "Strni stranski meni"
              }
              title={
                sidebarCollapsed
                  ? "Razširi stranski meni"
                  : "Strni stranski meni"
              }
              className="cp-btn-sm cp-btn-secondary hidden px-2.5 lg:inline-flex"
            >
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
                <rect x="3" y="4" width="18" height="16" rx="2" />
                <path d="M9 4v16" />
              </svg>
            </button>
          ) : null}
          <Link href="/" className="inline-flex shrink-0 items-center">
            <span
              className="inline-flex items-baseline font-sans text-[22px] leading-none font-extrabold tracking-tight text-[var(--cp-text)] select-none"
              aria-label="geopodatki"
            >
              <span>ge</span>
              <span
                className="inline-flex translate-y-[0.09em] items-center text-[var(--cp-text)]"
                style={{ marginLeft: "-0.015em", marginRight: "-0.045em" }}
              >
                <GeopodatkiDatumMark size={17} />
              </span>
              <span>podatki</span>
            </span>
          </Link>
          <span
            data-testid="admin-header-section-label"
            className="cp-badge hidden font-mono text-[10px] sm:inline-flex"
          >
            {sectionLabel}
          </span>
          {paymentMode ? (
            <span
              className={`cp-badge hidden font-mono text-[10px] xl:inline-flex ${
                paymentMode === "live" ? "cp-badge-ok" : "cp-badge-warn"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  paymentMode === "live"
                    ? "bg-[var(--cp-ok)]"
                    : "bg-[var(--cp-warn)]"
                }`}
              />
              {paymentMode === "live" ? "STRIPE LIVE" : "STRIPE TEST"}
            </span>
          ) : null}
        </div>

        {/* Global Production-First Environment Control */}
        {opsMode && onOpsModeChange ? (
          <div ref={modeMenuRef} className="relative hidden md:block">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={modeMenuOpen}
              aria-label="Globalni filter okolja"
              onClick={() => setModeMenuOpen((prev) => !prev)}
              className={`inline-flex h-8 items-center gap-2 rounded-full border px-3 text-xs font-medium transition ${
                opsMode === "live"
                  ? "border-[var(--cp-border-strong)] bg-[var(--cp-surface-2)] text-[var(--cp-text-secondary)] hover:border-[var(--cp-ok-border)] hover:text-[var(--cp-text)]"
                  : opsMode === "test"
                    ? "border-[var(--cp-warn-border)] bg-[var(--cp-warn-soft)] text-[var(--cp-warn)]"
                    : "border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] text-[var(--cp-accent)]"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  opsMode === "live"
                    ? "bg-[var(--cp-ok)]"
                    : opsMode === "test"
                      ? "bg-[var(--cp-warn)]"
                      : "bg-[var(--cp-accent)]"
                }`}
              />
              <span>
                {opsMode === "live"
                  ? "Produkcija"
                  : opsMode === "test"
                    ? "Testni"
                    : "Vsi"}
              </span>
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                className={`transition-transform ${modeMenuOpen ? "rotate-180" : ""}`}
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>

            {modeMenuOpen ? (
              <div
                role="menu"
                aria-label="Izberite pogled okolja"
                className="absolute right-0 z-50 mt-2 w-44 overflow-hidden rounded-xl border border-[var(--cp-border-strong)] bg-[var(--cp-surface)] p-1 shadow-[var(--cp-shadow-md)]"
              >
                {(
                  [
                    {
                      val: "live",
                      text: "Produkcija",
                      dot: "bg-[var(--cp-ok)]",
                    },
                    {
                      val: "test",
                      text: "Testni",
                      dot: "bg-[var(--cp-warn)]",
                    },
                    {
                      val: "all",
                      text: "Vsi",
                      dot: "bg-[var(--cp-accent)]",
                    },
                  ] as const
                ).map((opt) => {
                  const active = opsMode === opt.val

                  return (
                    <button
                      key={opt.val}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      onClick={() => {
                        onOpsModeChange(opt.val)
                        setModeMenuOpen(false)
                      }}
                      className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-medium transition ${
                        active
                          ? "bg-[var(--cp-surface-hover)] text-[var(--cp-text)]"
                          : "text-[var(--cp-text-secondary)] hover:bg-[var(--cp-surface-2)] hover:text-[var(--cp-text)]"
                      }`}
                    >
                      <span className="inline-flex items-center gap-2">
                        <span className={`h-2 w-2 rounded-full ${opt.dot}`} />
                        {opt.text}
                      </span>
                      {active ? (
                        <span
                          aria-hidden="true"
                          className="text-[var(--cp-accent)]"
                        >
                          ✓
                        </span>
                      ) : null}
                    </button>
                  )
                })}
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="flex shrink-0 items-center gap-2">
          {showOperatorActions ? (
            <button
              type="button"
              disabled={addingPasskey}
              onClick={() => void handleAddPasskey()}
              title="Registrirajte nov ključ Passkey za prijavo operaterja"
              className="cp-btn-sm cp-btn-secondary hidden md:inline-flex"
            >
              {addingPasskey ? "Dodajanje..." : "Passkey"}
            </button>
          ) : null}
          {umamiBaseUrl ? (
            <a
              href={umamiBaseUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="cp-btn-sm cp-btn-secondary hidden sm:inline-flex"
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
            className="cp-btn-sm cp-btn-secondary hidden xl:inline-flex"
          >
            Portal ↗
          </a>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={label}
            title={label}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--cp-border-strong)] bg-[var(--cp-surface-2)] text-[var(--cp-text)] transition hover:border-[var(--cp-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--cp-accent)]"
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
                <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l1.41 1.41" />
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
        <div className="border-b border-[var(--cp-border)] bg-[var(--cp-surface)] px-4 py-1.5 text-center font-mono text-xs text-[var(--cp-text)]">
          {passkeyMsg}
        </div>
      ) : null}
    </header>
  )
}
