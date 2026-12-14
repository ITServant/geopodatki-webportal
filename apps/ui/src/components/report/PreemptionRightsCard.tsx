import type { PreemptionEvaluationResult } from "@itservant/mod-cadastre"

import { Link } from "@/lib/navigation"

export function PreemptionRightsCard({
  preemption,
  subjectKey,
}: {
  preemption: PreemptionEvaluationResult
  subjectKey?: string
}) {
  return (
    <section className="mt-6 rounded-xl border border-[var(--gp-border)] bg-[var(--gp-paper-elevated)] p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">
          Zakonita predkupna pravica (preverba pred prodajo)
        </h2>
        <span
          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
            preemption.hasStatutoryPreemption
              ? "bg-amber-100 text-amber-900"
              : "bg-emerald-100 text-emerald-900"
          }`}
        >
          {preemption.hasStatutoryPreemption
            ? "Zaznana predkupna pravica"
            : "Brez zaznane sektorske predkupne pravice"}
        </span>
      </div>

      {preemption.hits.length > 0 ? (
        <ul className="mt-3 space-y-2 text-sm">
          {preemption.hits.map((hit) => (
            <li
              key={hit.holderCode}
              className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-paper)] p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">
                  {hit.holderLabelSl} ·{" "}
                  <span className="font-normal text-[var(--gp-ink-muted)]">
                    {hit.statuteRef}
                  </span>
                </span>
                <span
                  className={`rounded px-2 py-0.5 text-xs font-medium ${
                    hit.applies
                      ? "bg-amber-100 text-amber-900"
                      : "bg-black/5 text-[var(--gp-ink-muted)]"
                  }`}
                >
                  {hit.applies
                    ? hit.responseDays
                      ? `Rok ${String(hit.responseDays)} dni`
                      : "Velja"
                    : "Izvzeto"}
                </span>
              </div>
              <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
                {hit.applies
                  ? hit.summarySl
                  : (hit.exemptedReasonSl ?? hit.summarySl)}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-[var(--gp-ink-muted)]">
          Na podlagi razpoložljivih podatkov ni zaznanih posebnih sektorskih
          predkupnih pravic.
        </p>
      )}

      <p className="mt-3 text-xs text-[var(--gp-ink-muted)]">
        {preemption.advisoryNoteSl}
      </p>

      {subjectKey ? (
        <p className="mt-3 border-t border-[var(--gp-border)] pt-2.5 text-xs text-[var(--gp-ink-muted)]">
          <Link
            href={`/predlogi?predmet=${encodeURIComponent(subjectKey)}`}
            className="hover:text-[var(--gp-accent-strong)] hover:underline"
          >
            Ste opazili neskladje ali pogrešate določen podatek? Sporočite nam →
          </Link>
        </p>
      ) : null}
    </section>
  )
}
