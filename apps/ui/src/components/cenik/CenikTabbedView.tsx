"use client"

import type { PriceVersionDisplay } from "@itservant/mod-ops"
import { Check } from "lucide-react"
import { useState } from "react"

import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { formatEur } from "@/lib/format-si"
import { Link } from "@/lib/navigation"

export type CenikTab = "zasebniki" | "podjetja"

export function CenikTabbedView({
  initialTab,
  consumerItems,
  businessPlans,
  creditPacks,
  nonVatLabel,
}: {
  readonly initialTab: CenikTab
  readonly consumerItems: readonly PriceVersionDisplay[]
  readonly businessPlans: readonly PriceVersionDisplay[]
  readonly creditPacks: readonly PriceVersionDisplay[]
  readonly nonVatLabel: string
}) {
  const [activeTab, setActiveTab] = useState<CenikTab>(initialTab)

  const handleSelectTab = (tab: CenikTab) => {
    setActiveTab(tab)
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href)
      url.searchParams.set("tab", tab)
      window.history.replaceState(null, "", url.href)
    }
  }

  return (
    <div className="min-h-screen bg-[var(--gp-bg)] text-[var(--gp-ink)]">
      <MarcomHeader />
      <div className="mx-auto w-full max-w-[1440px] space-y-8 px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-col items-center space-y-4 pt-2 text-center">
          <div className="space-y-1.5">
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
              {activeTab === "zasebniki"
                ? "Cenik za zasebnike"
                : "Cenik za podjetja"}
            </h1>
            <p className="text-sm text-[var(--gp-ink-muted)] sm:text-base">
              {activeTab === "zasebniki"
                ? "Enkratna naročila brez naročnine."
                : "Letna naročnina = 10 × mesečna cena (2 meseca brezplačno)."}
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Izbira cenika"
            className="gp-seg inline-flex justify-center gap-1 rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "zasebniki"}
              onClick={() => {
                handleSelectTab("zasebniki")
              }}
              className={`min-h-[38px] rounded-full px-5 py-1.5 text-sm font-semibold transition ${
                activeTab === "zasebniki"
                  ? "bg-[var(--gp-surface)] text-[var(--gp-ink)] shadow-sm"
                  : "text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
              }`}
            >
              Zasebniki
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "podjetja"}
              onClick={() => {
                handleSelectTab("podjetja")
              }}
              className={`min-h-[38px] rounded-full px-5 py-1.5 text-sm font-semibold transition ${
                activeTab === "podjetja"
                  ? "bg-[var(--gp-surface)] text-[var(--gp-ink)] shadow-sm"
                  : "text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
              }`}
            >
              Podjetja
            </button>
          </div>
        </div>

        {activeTab === "zasebniki" ? (
          <section
            role="tabpanel"
            aria-label="Cenik za zasebnike"
            className="space-y-6"
          >
            {consumerItems
              .filter((item) => item.sku === "summary_free")
              .map((freeItem) => (
                <div
                  key={freeItem.sku}
                  className="flex flex-col justify-between gap-4 rounded-2xl border border-[var(--gp-status-ok)]/40 bg-[var(--gp-surface)] p-5 shadow-sm sm:flex-row sm:items-center"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-semibold tracking-tight text-[var(--gp-ink)]">
                        {freeItem.nameSl}
                      </h2>
                      <span className="gp-num rounded-full bg-[var(--gp-status-ok)] px-2.5 py-0.5 text-xs font-semibold text-[var(--gp-status-contrast)]">
                        {formatEur(freeItem.amountEur)} · Brez prijave
                      </span>
                    </div>
                    <p className="text-sm text-[var(--gp-ink-muted)]">
                      {freeItem.featuresSl.join(" · ")}
                    </p>
                  </div>
                  <Link
                    href="/"
                    className="inline-flex shrink-0 justify-center rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-5 py-2 text-sm font-semibold text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)]"
                  >
                    Odprite zemljevid
                  </Link>
                </div>
              ))}

            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
              {consumerItems
                .filter((item) => item.sku !== "summary_free")
                .map((item) => (
                  <div
                    key={item.sku}
                    className={`gp-price relative flex flex-col justify-between rounded-2xl border bg-[var(--gp-surface)] p-6 shadow-sm ${
                      item.highlighted
                        ? "border-[var(--gp-accent)] ring-1 ring-[var(--gp-accent)]/20"
                        : "border-[var(--gp-line)]"
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h2 className="text-lg font-semibold tracking-tight text-[var(--gp-ink)]">
                          {item.nameSl}
                        </h2>
                        {item.highlighted ? (
                          <span className="shrink-0 rounded-full bg-[var(--gp-accent)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--gp-accent-contrast)]">
                            Najbolj priljubljeno
                          </span>
                        ) : null}
                      </div>
                      <p className="gp-num mt-2 text-2xl font-bold text-[var(--gp-ink)]">
                        {formatEur(item.amountEur)}
                      </p>
                      <ul className="mt-4 list-none space-y-2 text-sm text-[var(--gp-ink-muted)]">
                        {item.featuresSl.map((feat) => (
                          <li key={feat} className="flex items-start gap-2">
                            <Check
                              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gp-status-ok)]"
                              aria-hidden="true"
                            />
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <Link
                      href={`/?sku=${item.sku}`}
                      className="mt-6 inline-flex justify-center rounded-full bg-[var(--gp-accent-strong)] px-4 py-2 text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)]"
                    >
                      Izberite
                    </Link>
                  </div>
                ))}
            </div>
          </section>
        ) : (
          <div
            role="tabpanel"
            aria-label="Cenik za podjetja"
            className="space-y-8"
          >
            <section className="grid grid-cols-1 gap-6 md:grid-cols-3">
              {businessPlans.map((item) => (
                <div
                  key={item.sku}
                  className={`gp-price flex flex-col justify-between rounded-2xl border bg-[var(--gp-surface)] p-6 shadow-sm ${
                    item.highlighted
                      ? "border-[var(--gp-accent)] ring-1 ring-[var(--gp-accent)]/20"
                      : "border-[var(--gp-line)]"
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="text-lg font-semibold tracking-tight text-[var(--gp-ink)]">
                        {item.nameSl}
                      </h2>
                      {item.highlighted ? (
                        <span className="shrink-0 rounded-full bg-[var(--gp-accent)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--gp-accent-contrast)]">
                          Najbolj priljubljeno
                        </span>
                      ) : null}
                    </div>
                    <p className="gp-num mt-2 text-2xl font-bold text-[var(--gp-ink)]">
                      {formatEur(item.amountEur)}{" "}
                      <span className="text-sm font-normal text-[var(--gp-ink-muted)]">
                        / mesec
                      </span>
                    </p>
                    <ul className="mt-4 list-none space-y-2 text-sm text-[var(--gp-ink-muted)]">
                      {item.featuresSl.map((feat) => (
                        <li key={feat} className="flex items-start gap-2">
                          <Check
                            className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gp-status-ok)]"
                            aria-hidden="true"
                          />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <Link
                    href={`/partnerji?sku=${item.sku}`}
                    className="mt-6 inline-flex justify-center rounded-full bg-[var(--gp-accent-strong)] px-4 py-2 text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)]"
                  >
                    Izberite {item.nameSl}
                  </Link>
                </div>
              ))}
            </section>

            <section className="space-y-4">
              <h2 className="text-lg font-semibold tracking-tight sm:text-xl">
                Paketi kreditov (24-mesečna veljavnost, brez naročnine)
              </h2>
              <div className="grid gap-6 sm:grid-cols-2">
                {creditPacks.map((item) => (
                  <div
                    key={item.sku}
                    className="gp-price flex flex-col justify-between rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm"
                  >
                    <div>
                      <h3 className="text-base font-semibold text-[var(--gp-ink)]">
                        {item.nameSl}
                      </h3>
                      <p className="gp-num mt-1 text-2xl font-bold text-[var(--gp-ink)]">
                        {formatEur(item.amountEur)}
                      </p>
                      <ul className="mt-3 list-none space-y-1.5 text-sm text-[var(--gp-ink-muted)]">
                        {item.featuresSl.map((feat) => (
                          <li key={feat} className="flex items-start gap-2">
                            <Check
                              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gp-status-ok)]"
                              aria-hidden="true"
                            />
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <Link
                      href={`/partnerji?sku=${item.sku}`}
                      className="mt-5 inline-flex justify-center rounded-full bg-[var(--gp-accent-strong)] px-4 py-2 text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)]"
                    >
                      Naročite {item.nameSl}
                    </Link>
                  </div>
                ))}
              </div>
            </section>
            <section className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-5 text-sm text-[var(--gp-ink-muted)]">
              <p className="font-semibold text-[var(--gp-ink)]">
                Načina plačila za podjetja in agencije
              </p>
              <p className="mt-1">
                Podpiramo takojšnje kartično plačilo (Stripe) ter nakazilo na
                poslovni TRR (Revolut Business SEPA) z 15-dnevnim rokom plačila.
              </p>
            </section>
          </div>
        )}

        <p className="text-center text-xs text-[var(--gp-ink-muted)]">
          {nonVatLabel}
        </p>
      </div>
      <MarcomFooter />
    </div>
  )
}
