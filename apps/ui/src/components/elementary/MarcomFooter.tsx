import { Logo } from "@/components/brand/Logo"
import { Link } from "@/lib/navigation"

const REGISTRY_LINKS = [
  { href: "/pravno/viri#gurs-kn", label: "GURS (KN, RPE, ETN, REN, ZKGJI)" },
  { href: "/pravno/viri#mnvp-pis", label: "MNVP (PIS, NRP, OPN / OPPN)" },
  {
    href: "/pravno/viri#drsv-geozs",
    label: "DRSV in ARSO (vode, narava, hrup)",
  },
  {
    href: "/pravno/viri#mk-evrd",
    label: "MK / ZVKD (kulturna dediščina eVRD)",
  },
  {
    href: "/pravno/viri#mkgp-gerk",
    label: "MKGP in ZGS (GERK, boniteta, gozdovi)",
  },
  {
    href: "/pravno/viri#mope-drsi-pvgis",
    label: "MOPE, DRSI / DARS in EU JRC (EIz, ceste, PVGIS)",
  },
] as const

const TOOL_LINKS = [
  { href: "/", label: "Interaktivni zemljevid" },
  { href: "/iskalnik", label: "Kriterijski iskalnik parcel" },
  { href: "/izracun", label: "Izračun donosnosti" },
  { href: "/cenik/zasebniki", label: "Cenik za zasebnike" },
  { href: "/cenik/podjetja", label: "Cenik za podjetja" },
  { href: "/moje/parcele", label: "Moje parcele" },
  { href: "/partnerji", label: "Partnerji" },
] as const

const GUIDE_LINKS = [
  {
    href: "/vodnik/zakaj-ne-prikazujemo-lastnikov-ezk",
    label: "Zakaj ne prikazujemo lastnikov (eZK)",
  },
  { href: "/vodnik", label: "Vsi vodniki" },
  { href: "/slovar", label: "Slovar pojmov" },
  { href: "/api-docs", label: "API dokumentacija" },
  { href: "/pravno", label: "Pravno središče" },
  { href: "/predlogi", label: "Predlogi in pripombe" },
  { href: "/kontakt", label: "Kontakt in podpora" },
] as const

const LEGAL_BOTTOM_LINKS = [
  { href: "/pravno/impressum", label: "Impressum" },
  { href: "/pravno/pogoji", label: "Splošni pogoji" },
  { href: "/pravno/zasebnost", label: "Zasebnost (GDPR)" },
  { href: "/pravno/piskotki", label: "Piškotki" },
  { href: "/pravno/viri", label: "Viri in licence" },
] as const

export function MarcomFooter() {
  return (
    <footer className="mt-12 w-full border-t border-[var(--gp-line)] bg-[var(--gp-surface)] text-sm text-[var(--gp-ink-muted)]">
      <div className="mx-auto w-full max-w-[1440px] space-y-8 px-4 py-10 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-4">
          {/* Column 1: Operater */}
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Link href="/" className="inline-flex items-center">
                <Logo wordmarkPx={22} />
              </Link>
              <span className="rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--gp-ink-muted)]">
                Javna beta
              </span>
            </div>
            <p className="text-xs leading-relaxed">
              Operater platforme:{" "}
              <a
                href="https://www.bizi.si/ECO-VIVO-D-O-O/"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[var(--gp-ink)] underline-offset-4 hover:text-[var(--gp-accent)] hover:underline"
              >
                ECO-VIVO d.o.o.
              </a>
            </p>
            <p className="text-xs leading-relaxed">
              Kartično plačilo Stripe · SEPA nakazilo na račun podjetja
            </p>
            <p className="text-xs">
              Podpora:{" "}
              <a
                href="mailto:podpora@geopodatki.si"
                className="font-medium text-[var(--gp-ink)] underline-offset-4 hover:text-[var(--gp-accent)] hover:underline"
              >
                podpora@geopodatki.si
              </a>
              <span className="mx-1.5" aria-hidden="true">
                ·
              </span>
              <Link
                href="/kontakt"
                className="font-medium text-[var(--gp-ink)] underline-offset-4 hover:text-[var(--gp-accent)] hover:underline"
              >
                Kontakt
              </Link>
              <span className="mx-1.5" aria-hidden="true">
                ·
              </span>
              <Link
                href="/predlogi"
                className="font-medium text-[var(--gp-ink)] underline-offset-4 hover:text-[var(--gp-accent)] hover:underline"
              >
                Predlogi
              </Link>
            </p>
          </div>

          {/* Column 2: Javni registri in podatki */}
          <div className="space-y-3">
            <h2 className="font-mono text-xs font-semibold tracking-wide text-[var(--gp-ink)] uppercase">
              Javni registri in podatki
            </h2>
            <ul className="space-y-2 text-xs">
              {REGISTRY_LINKS.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="underline-offset-4 transition hover:text-[var(--gp-accent)] hover:underline"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Column 3: Orodja in cenik */}
          <div className="space-y-3">
            <h2 className="font-mono text-xs font-semibold tracking-wide text-[var(--gp-ink)] uppercase">
              Orodja in cenik
            </h2>
            <ul className="space-y-2 text-xs">
              {TOOL_LINKS.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="underline-offset-4 transition hover:text-[var(--gp-accent)] hover:underline"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Column 4: Vodniki in dokumentacija */}
          <div className="space-y-3">
            <h2 className="font-mono text-xs font-semibold tracking-wide text-[var(--gp-ink)] uppercase">
              Vodniki in dokumentacija
            </h2>
            <ul className="space-y-2 text-xs">
              {GUIDE_LINKS.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="underline-offset-4 transition hover:text-[var(--gp-accent)] hover:underline"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Full-Width Safe-Harbor Disclaimer */}
        <div className="border-t border-[var(--gp-line)] pt-5">
          <p className="text-xs leading-relaxed text-[var(--gp-ink-muted)]">
            geopodatki.si je neodvisna prostorska in katastrska analitična
            platforma podjetja ECO-VIVO d.o.o. Prikazani podatki so informativne
            narave in ne nadomeščajo uradnega geodetskega postopka, lokacijske
            informacije ali izpisa iz zemljiške knjige.
          </p>
        </div>

        {/* Bottom Legal Bar */}
        <div className="flex flex-col justify-between gap-4 border-t border-[var(--gp-line)] pt-5 text-xs sm:flex-row sm:items-center">
          <p>© 2026 ECO-VIVO d.o.o. Vse pravice pridržane.</p>
          <nav
            aria-label="Pravni dokumenti"
            className="flex flex-wrap items-center gap-x-5 gap-y-2"
          >
            {LEGAL_BOTTOM_LINKS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="font-medium underline-offset-4 transition hover:text-[var(--gp-accent)] hover:underline"
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>

        <p className="text-center text-[11px] text-[var(--gp-ink-muted)]">
          Developed by ITServant | Engineered. Deployed. Served.
        </p>
      </div>
    </footer>
  )
}
