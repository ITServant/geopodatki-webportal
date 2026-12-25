import { CheckCircle2, Info } from "lucide-react"

export function ReportTrustBox({
  className = "",
}: {
  readonly className?: string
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
            <strong className="text-[var(--gp-ink)]">ETN transakcije</strong> in
            oceno vrednosti
          </li>
          <li>
            <strong className="text-[var(--gp-ink)]">
              OPN / FZ / FI / BTP
            </strong>{" "}
            parametre in prostorske pogoje
          </li>
          <li>
            Presojo{" "}
            <strong className="text-[var(--gp-ink)]">GZ-1 / GZ-1B</strong>,{" "}
            <strong className="text-[var(--gp-ink)]">eVRD</strong> in okoljskih
            režimov
          </li>
          <li>
            CAD izvoz{" "}
            <strong className="text-[var(--gp-ink)]">DXF / GPKG</strong>{" "}
            (EPSG:3794) pri ustreznem paketu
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
      </div>
    </section>
  )
}
