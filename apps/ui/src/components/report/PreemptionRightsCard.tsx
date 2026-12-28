import type { PreemptionEvaluationResult } from "@itservant/mod-cadastre"

import { Link } from "@/lib/navigation"

const SL_ABBREV_END_RE =
  /(?:^|[\s(])(?:čl|odst|tč|št|st|oz|npr|ipd|itd|dr|mag|ing|k\.o|d\.o\.o|s\.p|l\.l\.c|\d{1,3})\.$/i

/**
 * Splits Slovenian legal advisory text into full sentences without breaking
 * on ordinal numbers (`66.`) or legal abbreviations (`čl.`, `odst.`, `k.o.`).
 */
export function splitAdvisorySentencesSl(text: string): string[] {
  const normalized = text.replaceAll(/\s+/g, " ").trim()
  if (!normalized) return []

  const rawParts = normalized.split(/(?<=[.!?])\s+/)
  const sentences: string[] = []
  let buffer = ""

  for (const part of rawParts) {
    const trimmed = part.trim()
    if (!trimmed) continue
    buffer = buffer ? `${buffer} ${trimmed}` : trimmed
    const startsLowerOrCloseParen = /^[a-zčšž)]/.test(trimmed)
    if (sentences.length > 0 && startsLowerOrCloseParen && buffer === trimmed) {
      sentences[sentences.length - 1] = `${sentences.at(-1)} ${trimmed}`
      buffer = ""
      continue
    }
    if (!SL_ABBREV_END_RE.test(buffer)) {
      sentences.push(buffer)
      buffer = ""
    }
  }
  if (buffer) {
    if (sentences.length > 0 && SL_ABBREV_END_RE.test(sentences.at(-1)!)) {
      sentences[sentences.length - 1] = `${sentences.at(-1)} ${buffer}`
    } else {
      sentences.push(buffer)
    }
  }

  return sentences
}

export function PreemptionRightsCard({
  preemption,
  subjectKey,
  municipalityNoticeSl,
}: {
  preemption: PreemptionEvaluationResult
  subjectKey?: string
  municipalityNoticeSl?: string | null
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
              : "gp-chip-positive-soft"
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

      {municipalityNoticeSl ? (
        <p className="mt-3 rounded-lg border border-[var(--gp-border)] bg-[var(--gp-paper)] px-3 py-2 text-xs leading-relaxed text-[var(--gp-ink-muted)]">
          {municipalityNoticeSl}
        </p>
      ) : null}

      <div className="mt-3 space-y-1.5 text-xs leading-relaxed text-[var(--gp-ink-muted)]">
        <p className="font-semibold text-[var(--gp-ink)]">Opozorilo</p>
        <ul className="list-disc space-y-1 pl-4">
          {splitAdvisorySentencesSl(preemption.advisoryNoteSl).map(
            (sentence, idx) => (
              <li key={sentence}>
                {idx === 0 ? (
                  <>
                    <strong className="text-[var(--gp-ink)]">
                      Pred sklenitvijo pogodbe:
                    </strong>{" "}
                    {sentence}
                  </>
                ) : (
                  sentence
                )}
              </li>
            )
          )}
        </ul>
      </div>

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
