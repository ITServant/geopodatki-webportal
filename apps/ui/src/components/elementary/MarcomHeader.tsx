import { Logo } from "@/components/brand/Logo"
import { ThemeToggle } from "@/components/theme/ThemeToggle"
import { Link } from "@/lib/navigation"

const NAV_LINKS = [
  { href: "/zemljevid", label: "Zemljevid" },
  { href: "/iskalnik", label: "Iskalnik" },
  { href: "/izracun", label: "Izračun" },
  { href: "/cenik/zasebniki", label: "Cenik" },
  { href: "/vodnik", label: "Vodnik" },
  { href: "/partnerji", label: "Partnerji" },
] as const

export function MarcomHeader({ ctaHref }: { readonly ctaHref?: string }) {
  return (
    <header className="gp-nav sticky top-4 z-30 mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-nav-bg)] px-5 py-2.5 shadow-[var(--gp-nav-shadow)] backdrop-blur-md sm:rounded-full">
      <Link href="/" className="inline-flex items-center">
        <Logo wordmarkPx={27} />
      </Link>

      <nav
        aria-label="Glavna navigacija"
        className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-[var(--gp-ink-muted)] sm:text-sm"
      >
        {NAV_LINKS.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="transition hover:text-[var(--gp-ink)]"
          >
            {item.label}
          </Link>
        ))}
      </nav>

      <div className="flex items-center gap-2.5">
        {ctaHref ? (
          <a
            href={ctaHref}
            className="inline-flex items-center rounded-full bg-[var(--gp-accent-strong)] px-4 py-1.5 text-xs font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)]"
          >
            Prednostni dostop
          </a>
        ) : null}
        <ThemeToggle />
      </div>
    </header>
  )
}
