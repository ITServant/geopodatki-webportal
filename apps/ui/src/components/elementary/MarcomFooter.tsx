import { Logo } from "@/components/brand/Logo"
import { FooterCookieSettingsLink } from "@/components/elementary/CookieConsent"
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
  { href: "/obcine", label: "Občine (212)" },
] as const

const TOOL_LINKS = [
  { href: "/", label: "Interaktivni zemljevid" },
  { href: "/legalizacija", label: "Predpreverjanje legalizacije" },
  { href: "/kako-deluje", label: "Kako deluje" },
  { href: "/iskalnik", label: "Kriterijski iskalnik parcel" },
  { href: "/izracun", label: "Izračun donosnosti" },
  { href: "/cenik/zasebniki", label: "Cenik za zasebnike" },
  { href: "/cenik/podjetja", label: "Cenik za podjetja" },
  { href: "/ponudba-po-meri", label: "Ponudba po meri" },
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

const COPYRIGHT_START_YEAR = 2026

function getCopyrightYearLabel(): string {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    year: "numeric",
    timeZone: "Europe/Ljubljana",
  })
  const currentYear = Number(formatter.format(new Date()))

  return currentYear > COPYRIGHT_START_YEAR
    ? `${COPYRIGHT_START_YEAR}–${currentYear}`
    : String(COPYRIGHT_START_YEAR)
}

export function MarcomFooter() {
  const copyrightYear = getCopyrightYearLabel()

  return (
    <footer className="mt-12 w-full border-t border-[var(--gp-line)] bg-[var(--gp-surface)] text-sm text-[var(--gp-ink-muted)]">
      <div className="mx-auto w-full max-w-[1440px] space-y-8 px-4 py-10 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-4">
          {/* Column 1: Operater */}
          <div className="space-y-3">
            <div>
              <Link href="/" className="inline-flex items-center">
                <Logo wordmarkPx={22} />
              </Link>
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
          <p suppressHydrationWarning>
            © {copyrightYear} ECO-VIVO d.o.o. Vse pravice pridržane.
          </p>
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
            <FooterCookieSettingsLink />
          </nav>
        </div>

        <div className="space-y-4">
          <div className="gp-scanner-hairline" aria-hidden="true">
            <span className="gp-scanner-beam motion-reduce:hidden motion-reduce:animate-none" />
          </div>
          <p className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 text-center text-[11px] text-[var(--gp-ink-muted)] opacity-50 transition-opacity duration-200 focus-within:opacity-90 hover:opacity-90">
            <span>
              Developed by{" "}
              <a
                href="https://andrej.sluga.me"
                target="_blank"
                rel="noopener noreferrer"
                className="underline-offset-4 transition hover:text-[var(--gp-accent)] hover:underline"
              >
                ITServant
              </a>{" "}
              | Engineered. Deployed. Served.
            </span>
            <a
              href="https://github.com/ITServant"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="ITServant on GitHub"
              className="inline-flex items-center transition hover:text-[var(--gp-accent)]"
            >
              <svg
                viewBox="0 0 16 16"
                width="13"
                height="13"
                fill="currentColor"
                aria-hidden="true"
              >
                <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
              </svg>
            </a>
          </p>
        </div>
      </div>
    </footer>
  )
}
