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
      <div className="mx-auto max-w-5xl space-y-8 px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4 pt-2">
          <div>
            <h1 className="text-[clamp(2rem,4vw,3rem)] font-extrabold tracking-[-0.025em]">
              {activeTab === "zasebniki"
                ? "Cenik za zasebnike"
                : "Cenik za podjetja"}
            </h1>
            <p className="mt-1 text-base text-[var(--gp-ink-muted)]">
              {activeTab === "zasebniki"
                ? "Enkratna naročila brez naročnine."
                : "Letna naročnina = 10 × mesečna cena (2 meseca brezplačno)."}{" "}
              {nonVatLabel}
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Izbira cenika"
            className="gp-seg inline-flex flex-wrap justify-center gap-1 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-1 sm:rounded-full"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "zasebniki"}
              onClick={() => {
                handleSelectTab("zasebniki")
              }}
              className={`min-h-[38px] rounded-full px-4 py-1.5 text-sm font-semibold transition ${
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
              className={`min-h-[38px] rounded-full px-4 py-1.5 text-sm font-semibold transition ${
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
            className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3"
          >
            {consumerItems.map((item) => (
              <div
                key={item.sku}
                className={`gp-price flex flex-col justify-between rounded-[12px] border bg-[var(--gp-surface)] p-5 ${
                  item.highlighted
                    ? "border-[var(--gp-accent)]"
                    : "border-[var(--gp-line)]"
                }`}
              >
                <div>
                  <h2 className="text-base font-bold text-[var(--gp-ink)]">
                    {item.nameSl}
                  </h2>
                  <p className="gp-num mt-2 text-[clamp(1.75rem,3vw,2.25rem)] font-bold text-[var(--gp-ink)]">
                    {formatEur(item.amountEur)}
                  </p>
                  <p className="mt-1 text-[13px] text-[var(--gp-ink-muted)]">
                    {nonVatLabel}
                  </p>
                  <ul className="mt-4 list-none space-y-2 text-[14px] text-[var(--gp-ink-muted)]">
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
                  href={
                    item.sku === "summary_free"
                      ? "/zemljevid"
                      : `/zemljevid?sku=${item.sku}`
                  }
                  className="mt-6 inline-flex justify-center rounded-full bg-[var(--gp-accent-strong)] px-4 py-2 text-sm font-semibold text-[var(--gp-accent-contrast)] hover:bg-[var(--gp-accent)]"
                >
                  {item.sku === "summary_free"
                    ? "Odprite zemljevid"
                    : "Izberite"}
                </Link>
              </div>
            ))}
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
                  className={`gp-price flex flex-col justify-between rounded-[12px] border bg-[var(--gp-surface)] p-6 ${
                    item.highlighted
                      ? "border-[var(--gp-accent)]"
                      : "border-[var(--gp-line)]"
                  }`}
                >
                  <div>
                    <h2 className="text-lg font-bold text-[var(--gp-ink)]">
                      {item.nameSl}
                    </h2>
                    <p className="gp-num mt-2 text-[clamp(1.75rem,4vw,2.5rem)] font-bold text-[var(--gp-ink)]">
                      {formatEur(item.amountEur)}{" "}
                      <span className="text-sm font-normal text-[var(--gp-ink-muted)]">
                        / mesec
                      </span>
                    </p>
                    <p className="mt-1 text-[13px] text-[var(--gp-ink-muted)]">
                      {nonVatLabel}
                    </p>
                    <ul className="mt-4 list-none space-y-2 text-[14px] text-[var(--gp-ink-muted)]">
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
                    href={`/?track=pro_partner_waitlist&sku=${item.sku}`}
                    className="mt-6 inline-flex justify-center rounded-full bg-[var(--gp-accent-strong)] px-4 py-2 text-sm font-semibold text-[var(--gp-accent-contrast)] hover:bg-[var(--gp-accent)]"
                  >
                    Izberite {item.nameSl}
                  </Link>
                </div>
              ))}
            </section>

            <section className="space-y-4">
              <h2 className="text-xl font-bold">
                Paketi kreditov (24-mesečna veljavnost, brez naročnine)
              </h2>
              <div className="grid gap-4 sm:grid-cols-2">
                {creditPacks.map((item) => (
                  <div
                    key={item.sku}
                    className="gp-price flex flex-col justify-between rounded-[12px] border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5"
                  >
                    <div>
                      <h3 className="text-base font-bold">{item.nameSl}</h3>
                      <p className="gp-num mt-1 text-[clamp(1.75rem,4vw,2.25rem)] font-bold">
                        {formatEur(item.amountEur)}
                      </p>
                      <p className="mt-1 text-[13px] text-[var(--gp-ink-muted)]">
                        {nonVatLabel}
                      </p>
                      <ul className="mt-3 list-none space-y-1.5 text-[14px] text-[var(--gp-ink-muted)]">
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
                      href={`/?track=pro_partner_waitlist&sku=${item.sku}`}
                      className="mt-5 inline-flex justify-center rounded-full bg-[var(--gp-accent-strong)] px-4 py-2 text-sm font-semibold text-[var(--gp-accent-contrast)] hover:bg-[var(--gp-accent)]"
                    >
                      Naročite {item.nameSl}
                    </Link>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        <MarcomFooter />
      </div>
    </div>
  )
}
