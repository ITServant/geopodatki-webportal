import { CheckCircle2, Info } from "lucide-react"

import { Link } from "@/lib/navigation"

export function ReportTrustBox({
  className = "",
  showSampleLink = false,
}: {
  readonly className?: string
  readonly showSampleLink?: boolean
}) {
  return (
    <section
      aria-label="Kaj dobite in česa poročilo ne nadomešča"
      className={`grid gap-4 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5 sm:grid-cols-2 ${className}`}
    >
      <div className="space-y-2">
        <h3 className="inline-flex items-center gap-1.5 text-sm font-bold text-[var(--gp-ink)]">
          <CheckCircle2
            className="h-4 w-4 shrink-0 text-[var(--gp-status-ok)]"
            aria-hidden="true"
          />
          Kaj dobite
        </h3>
        <ul className="space-y-1 text-xs leading-relaxed text-[var(--gp-ink-muted)]">
          <li>
            Tržne primerljive{" "}
            <strong className="text-[var(--gp-ink)]">
              <abbr title="uradna evidenca prodajnih cen">ETN</abbr> transakcije
            </strong>{" "}
            (uradna evidenca prodajnih cen) in oceno vrednosti
          </li>
          <li>
            <strong className="text-[var(--gp-ink)]">
              <abbr title="občinski prostorski načrt">OPN</abbr> / FZ / FI / BTP
            </strong>{" "}
            (občinski prostorski načrt, koliko površine smete pozidati)
          </li>
          <li>
            Presojo{" "}
            <strong className="text-[var(--gp-ink)]">GZ-1 / GZ-1B</strong>,{" "}
            <strong className="text-[var(--gp-ink)]">
              <abbr title="varstvo kulturne dediščine">ZVKDS</abbr> / eVRD
            </strong>{" "}
            (varstvo kulturne dediščine) in okoljskih režimov
          </li>
          <li>
            CAD izvoz{" "}
            <strong className="text-[var(--gp-ink)]">
              <abbr title="CAD datoteka za projektanta ali geodeta">DXF</abbr> /
              GPKG
            </strong>{" "}
            (CAD datoteka za projektanta ali geodeta, EPSG:3794) pri ustreznem
            paketu
          </li>
        </ul>
      </div>
      <div className="space-y-2 border-t border-[var(--gp-line)] pt-4 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-5">
        <h3 className="inline-flex items-center gap-1.5 text-sm font-bold text-[var(--gp-ink)]">
          <Info
            className="h-4 w-4 shrink-0 text-[var(--gp-accent)]"
            aria-hidden="true"
          />
          Česa poročilo NE nadomešča
        </h3>
        <p className="text-xs leading-relaxed text-[var(--gp-ink-muted)]">
          Poročilo ne nadomešča uradnega izpiska iz{" "}
          <strong className="text-[var(--gp-ink)]">eZK</strong> (lastništvo,
          hipoteke in bremena) niti uradne{" "}
          <strong className="text-[var(--gp-ink)]">
            lokacijske informacije
          </strong>{" "}
          občine. Neposredne povezave in navodila za pridobitev obeh so
          vključeni v poročilo.
        </p>
        {showSampleLink ? (
          <div className="pt-1">
            <Link
              href="/povzetek/1723/699"
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs font-medium text-[var(--gp-ink-muted)] transition hover:text-[var(--gp-accent)] hover:underline"
            >
              Najprej poglejte primer: K.O. 1723 / 699 →
            </Link>
          </div>
        ) : null}
      </div>
    </section>
  )
}
