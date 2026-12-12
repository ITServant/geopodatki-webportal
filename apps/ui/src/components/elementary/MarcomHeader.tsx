"use client"

import { ChevronDown, User, Wrench } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import { Logo } from "@/components/brand/Logo"
import { ThemeToggle } from "@/components/theme/ThemeToggle"
import { getSessionCSR } from "@/lib/auth-client"
import { Link, usePathname } from "@/lib/navigation"

const NAV_LINKS = [
  { href: "/", label: "Zemljevid" },
  { href: "/cenik", label: "Cenik" },
  { href: "/vodnik", label: "Vodnik" },
] as const

const ADVANCED_TOOLS = [
  { href: "/iskalnik", label: "Kriterijski iskalnik parcel" },
  { href: "/izracun", label: "Izračun donosnosti" },
  { href: "/partnerji", label: "Partnerji" },
  { href: "/api-docs", label: "API dokumentacija" },
] as const

export function MarcomHeader() {
  const pathname = usePathname()
  const [toolsOpen, setToolsOpen] = useState(false)
  const [isSignedIn, setIsSignedIn] = useState(false)
  const menuRef = useRef<HTMLDivElement | null>(null)

  const handleMapResetClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (
      typeof window === "undefined" ||
      (pathname !== "/" && !pathname.startsWith("/zemljevid"))
    ) {
      return
    }
    e.preventDefault()
    window.dispatchEvent(new CustomEvent("gp:reset-map"))
  }

  useEffect(() => {
    async function checkSession() {
      try {
        const res = await getSessionCSR()
        if (res.data?.user) {
          setIsSignedIn(true)
        }
      } catch {
        // Ignore session fetch errors on public pages
      }
    }
    checkSession()
  }, [])

  useEffect(() => {
    const onOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setToolsOpen(false)
      }
    }
    document.addEventListener("mousedown", onOutside)

    return () => {
      document.removeEventListener("mousedown", onOutside)
    }
  }, [])

  return (
    <header className="sticky top-0 z-40 h-14 w-full border-b border-[var(--gp-line)] bg-[var(--gp-nav-bg)] backdrop-blur-md">
      <div className="mx-auto flex h-full w-full max-w-[1440px] items-center justify-between gap-2 px-4 sm:px-6 lg:px-8">
        {/* Left: Logo + Javna beta */}
        <div className="flex min-w-0 shrink-0 items-center gap-2">
          <Link
            href="/"
            onClick={handleMapResetClick}
            className="inline-flex shrink-0 items-center"
          >
            <Logo wordmarkPx={22} />
          </Link>
          <span className="hidden rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--gp-ink-muted)] sm:inline-block">
            Javna beta
          </span>
        </div>

        {/* Center: Primary links (visible on sm+; included in mobile menu below) */}
        <nav
          aria-label="Glavna navigacija"
          className="hidden items-center gap-6 text-sm font-medium text-[var(--gp-ink-muted)] sm:flex"
        >
          {NAV_LINKS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={item.href === "/" ? handleMapResetClick : undefined}
              className="whitespace-nowrap transition hover:text-[var(--gp-ink)]"
            >
              {item.label}
            </Link>
          ))}
        </nav>

        {/* Right: Napredna orodja dropdown + Moj račun / Prijava + ThemeToggle */}
        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <Link
            href="/racun"
            className="inline-flex h-9 items-center gap-1 rounded-lg border border-[var(--gp-line)] bg-[var(--gp-surface)] px-2 text-xs font-medium text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)] hover:bg-[var(--gp-surface-muted)] sm:gap-1.5 sm:px-3 sm:text-sm"
          >
            <User
              className="h-3.5 w-3.5 text-[var(--gp-accent)]"
              aria-hidden="true"
            />
            <span>{isSignedIn ? "Moj račun" : "Prijava"}</span>
          </Link>
          <div ref={menuRef} className="relative">
            <button
              type="button"
              aria-expanded={toolsOpen}
              onClick={() => {
                setToolsOpen((prev) => !prev)
              }}
              className="inline-flex h-9 items-center gap-1 rounded-lg border border-[var(--gp-line)] bg-[var(--gp-surface)] px-2 text-xs font-medium text-[var(--gp-ink)] transition hover:bg-[var(--gp-surface-muted)] sm:px-3 sm:text-sm"
            >
              <Wrench
                className="h-3.5 w-3.5 text-[var(--gp-accent)]"
                aria-hidden="true"
              />
              <span className="hidden sm:inline">Napredna orodja</span>
              <span className="sm:hidden">Orodja</span>
              <ChevronDown
                className="h-3.5 w-3.5 text-[var(--gp-ink-muted)]"
                aria-hidden="true"
              />
            </button>
            {toolsOpen ? (
              <div className="absolute right-0 z-50 mt-2 w-52 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-1.5 shadow-xl">
                <div className="mb-1 border-b border-[var(--gp-line)] pb-1 sm:hidden">
                  {NAV_LINKS.map((item) => (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => {
                        setToolsOpen(false)
                      }}
                      className="block rounded-lg px-3 py-2 text-sm font-semibold text-[var(--gp-ink)] transition hover:bg-[var(--gp-surface-muted)]"
                    >
                      {item.label}
                    </Link>
                  ))}
                </div>
                {ADVANCED_TOOLS.map((tool) => (
                  <Link
                    key={tool.href}
                    href={tool.href}
                    onClick={() => {
                      setToolsOpen(false)
                    }}
                    className="block rounded-lg px-3 py-2 text-sm text-[var(--gp-ink)] transition hover:bg-[var(--gp-surface-muted)]"
                  >
                    {tool.label}
                  </Link>
                ))}
              </div>
            ) : null}
          </div>

          <ThemeToggle />
        </div>
      </div>
    </header>
  )
}
