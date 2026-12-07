import { Link } from "@/lib/navigation"

const TOOL_LINKS = [
  { href: "/iskalnik", label: "Napredni iskalnik" },
  { href: "/izracun", label: "Izračun donosnosti" },
  { href: "/partnerji", label: "Partnerji" },
  { href: "/pravno", label: "Pravno" },
  { href: "/api-docs", label: "API dokumentacija" },
] as const

export function MarcomFooter() {
  return (
    <footer className="mt-10 border-t border-[var(--gp-line)] pt-6 text-sm text-[var(--gp-ink-muted)]">
      <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-start">
        <div className="space-y-1">
          <p className="font-medium text-[var(--gp-ink)]">
            Javna beta različica · Podatki GURS KN, RPE in MNVP PIS (CC BY 4.0)
            · Operater:{" "}
            <a
              href="https://www.bizi.si/ECO-VIVO-D-O-O/"
              target="_blank"
              rel="noopener noreferrer"
              className="underline-offset-4 hover:text-[var(--gp-accent)] hover:underline"
            >
              ECO VIVO d.o.o.
            </a>
          </p>
          <p>Developed by ITServant | Engineered. Deployed. Served.</p>
        </div>

        <nav
          aria-label="Orodja in pravne informacije"
          className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm"
        >
          {TOOL_LINKS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="font-medium text-[var(--gp-ink-muted)] underline-offset-4 transition hover:text-[var(--gp-accent)] hover:underline"
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </div>
    </footer>
  )
}
