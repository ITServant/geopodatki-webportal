"use client"

import { Building2, Check, Landmark } from "lucide-react"
import { useState } from "react"

import {
  CustomOfferFormClient,
  type OfferSegment,
} from "./CustomOfferFormClient"

const SEGMENT_DETAILS: Record<
  OfferSegment,
  {
    tabLabel: string
    eyebrow: string
    title: string
    description: string
    items: readonly string[]
  }
> = {
  enterprise: {
    tabLabel: "Podjetja in strokovne ekipe",
    eyebrow: "Komercialni sektor",
    title: "Podjetja in strokovne ekipe",
    description:
      "Banke, geodetski in arhitekturni biroji, večje nepremičninske agencije, investitorji ter odvetniške pisarne, ki potrebujejo:",
    items: [
      "več kot 5 uporabniških sedežev z enotnim upravljanjem vlog,",
      "višje mesečne kvote poročil PDF, DXF/GPKG in REST API zahtevkov,",
      "izvoze in integracije po meri za notranje delovne tokove,",
      "letno pogodbo z enotnim obračunom in SEPA plačilom.",
    ],
  },
  public: {
    tabLabel: "Občine in javni sektor",
    eyebrow: "Javni sektor",
    title: "Občine, upravne enote in javni sektor",
    description:
      "Občine, upravne enote, javne agencije in ministrstva za hiter pregled katastrskih in prostorskih omejitev ter evidenc:",
    items: [
      "postopek evidenčnega naročila po ZJN-3 (< 10.000 €/leto),",
      "izdaja UJP B2G e-Računa in delo prek naročilnice,",
      "skupinski dostop za strokovne službe in oddelke za prostor,",
      "jasna sledljivost javnih virov z navedbo datuma stanja.",
    ],
  },
}

export function CustomOfferSegmentClient() {
  const [segment, setSegment] = useState<OfferSegment>("enterprise")
  const active = SEGMENT_DETAILS[segment]

  return (
    <div className="space-y-12">
      {/* Segment switcher + contextual checklist */}
      <section className="space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1">
            <h2 className="text-2xl font-bold tracking-tight text-[var(--gp-ink)]">
              Komu je namenjena?
            </h2>
            <p className="text-sm text-[var(--gp-ink-muted)]">
              Izberite segment za prilagojen pregled pogojev in predizpolnjen
              obrazec spodaj.
            </p>
          </div>
          <div
            role="tablist"
            aria-label="Segment organizacije"
            className="inline-flex w-fit rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-1"
          >
            {(
              [
                { id: "enterprise", Icon: Building2 },
                { id: "public", Icon: Landmark },
              ] as const
            ).map(({ id, Icon }) => {
              const isSelected = segment === id

              return (
                <button
                  key={id}
                  role="tab"
                  type="button"
                  aria-selected={isSelected}
                  onClick={() => setSegment(id)}
                  className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition sm:text-sm ${
                    isSelected
                      ? "bg-[var(--gp-surface)] text-[var(--gp-ink)] shadow-sm"
                      : "text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{SEGMENT_DETAILS[id].tabLabel}</span>
                </button>
              )
            })}
          </div>
        </div>

        <div
          role="tabpanel"
          className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm sm:p-8"
        >
          <div className="flex items-center gap-2.5 text-[var(--gp-accent-strong)] dark:text-[var(--gp-accent)]">
            {segment === "enterprise" ? (
              <Building2 className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Landmark className="h-5 w-5" aria-hidden="true" />
            )}
            <p className="font-mono text-xs font-semibold tracking-wide uppercase">
              {active.eyebrow}
            </p>
          </div>
          <h3 className="mt-2 text-lg font-bold text-[var(--gp-ink)]">
            {active.title}
          </h3>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-[var(--gp-ink-muted)]">
            {active.description}
          </p>
          <ul className="mt-4 grid list-none grid-cols-1 gap-3 text-sm text-[var(--gp-ink)] md:grid-cols-2">
            {active.items.map((item) => (
              <li
                key={item}
                className="flex items-start gap-2.5 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3.5"
              >
                <Check
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gp-positive-soft-fg)]"
                  aria-hidden="true"
                />
                <span>{item}</span>
              </li>
            ))}
          </ul>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--gp-line)] pt-4">
            <p className="text-xs text-[var(--gp-ink-muted)]">
              Izbran segment samodejno predizpolni tip organizacije v spodnjem
              obrazcu.
            </p>
            <a
              href="#povprasevanje"
              className="text-xs font-semibold text-[var(--gp-accent-strong)] underline underline-offset-4 hover:opacity-90 dark:text-[var(--gp-accent)]"
            >
              Na obrazec za povpraševanje →
            </a>
          </div>
        </div>
      </section>

      {/* Intake Form */}
      <section id="povprasevanje" className="scroll-mt-24 space-y-4">
        <div className="space-y-1">
          <h2 className="text-2xl font-bold tracking-tight text-[var(--gp-ink)]">
            Oddajte povpraševanje za ponudbo po meri
          </h2>
          <p className="text-sm text-[var(--gp-ink-muted)]">
            Vnesite osnovne podatke o vaši organizaciji. Podatki se obdelujejo
            izključno za pripravo ponudbe po meri.
          </p>
        </div>
        <CustomOfferFormClient segment={segment} />
      </section>
    </div>
  )
}
