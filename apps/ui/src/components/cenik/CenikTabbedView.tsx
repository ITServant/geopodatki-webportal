"use client"

import {
  CREDIT_PACK_RATE_CARD,
  PREPAID_PRO_SEPA_OPTION,
  type PriceVersionDisplay,
} from "@itservant/mod-ops"
import { Check } from "lucide-react"
import { useSearchParams } from "next/navigation"
import { useState } from "react"

import { CenikComparisonMatrix } from "@/components/cenik/CenikComparisonMatrix"
import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { trackUmamiEvent } from "@/lib/analytics"
import { formatEur } from "@/lib/format-si"
import { Link } from "@/lib/navigation"

export type CenikTab = "zasebniki" | "podjetja"

export function CenikTabbedView({
  initialTab,
  consumerItems,
  creditPacks = CREDIT_PACK_RATE_CARD,
  businessPlans,
  nonVatLabel,
}: {
  readonly initialTab: CenikTab
  readonly consumerItems: readonly PriceVersionDisplay[]
  readonly creditPacks?: readonly PriceVersionDisplay[]
  readonly businessPlans: readonly PriceVersionDisplay[]
  readonly nonVatLabel: string
}) {
  const sortedConsumerItems = [...consumerItems].sort(
    (a, b) => a.amountEur - b.amountEur
  )
  const sortedCreditPacks = [...creditPacks].sort(
    (a, b) => a.amountEur - b.amountEur
  )
  const sortedBusinessPlans = [...businessPlans].sort(
    (a, b) => a.amountEur - b.amountEur
  )
  const searchParams = useSearchParams()
  const archetypeParam = searchParams.get("archetype")?.toUpperCase() ?? ""
  const isApartmentCheckout = archetypeParam === "STANOVANJE"

  const visibleConsumerItems = sortedConsumerItems.filter((item) => {
    if (item.sku === "summary_free" || item.sku === "dxf_only") return false
    if (isApartmentCheckout) {
      return item.sku === "pdf_report" || item.sku === "pdf_report_investor"
    }

    return item.sku !== "pdf_report_investor"
  })
  const dxfOnlyItem = !isApartmentCheckout
    ? (sortedConsumerItems.find((item) => item.sku === "dxf_only") ?? null)
    : null

  const [activeTab, setActiveTab] = useState<CenikTab>(initialTab)
  const [billingCycle, setBillingCycle] = useState<"monthly" | "annual">(
    "monthly"
  )
  const [selectedConsumerSku, setSelectedConsumerSku] =
    useState("bundle_pdf_dxf")
  const [selectedBusinessSku, setSelectedBusinessSku] = useState(
    "b2b_pro_plus_monthly"
  )
  const [matrixExpanded, setMatrixExpanded] = useState(false)

  const handleOpenMatrix = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation()
    if (!matrixExpanded) {
      trackUmamiEvent("cenik_matrix_expand", { tab: activeTab })
    }
    setMatrixExpanded(true)
    if (typeof window !== "undefined") {
      window.requestAnimationFrame(() => {
        document
          .getElementById("primerjava-paketov")
          ?.scrollIntoView({ behavior: "smooth", block: "start" })
      })
    }
  }

  const handleToggleMatrix = () => {
    setMatrixExpanded((prev) => {
      if (!prev) {
        trackUmamiEvent("cenik_matrix_expand", { tab: activeTab })
      }

      return !prev
    })
  }

  const handleSelectTab = (tab: CenikTab) => {
    if (tab !== activeTab) {
      trackUmamiEvent("cenik_tab_switch", { tab })
    }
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
                : "Mesečni ali letni zakup (-20 %) za geodete, arhitekte in nepremičninske agencije."}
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
            {sortedConsumerItems
              .filter((item) => item.sku === "summary_free")
              .map((freeItem) => (
                <div
                  key={freeItem.sku}
                  className="gp-card-positive-accent flex flex-col justify-between gap-4 rounded-2xl border bg-[var(--gp-surface)] p-5 shadow-sm sm:flex-row sm:items-center"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-semibold tracking-tight text-[var(--gp-ink)]">
                        {freeItem.nameSl}
                      </h2>
                      <span className="gp-badge-positive-solid gp-num rounded-full px-2.5 py-0.5 text-xs font-semibold">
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

            <div
              role="radiogroup"
              aria-label="Plačljivi paketi za zasebnike"
              className={`grid grid-cols-1 gap-6 pt-3 ${
                isApartmentCheckout
                  ? "mx-auto max-w-3xl md:grid-cols-2"
                  : "md:grid-cols-2 lg:grid-cols-3"
              }`}
            >
              {visibleConsumerItems.map((item) => {
                const selected = selectedConsumerSku === item.sku
                const isPdfReport = item.sku === "pdf_report"
                const featuresToShow = isPdfReport
                  ? [
                      "EIz (v pripravi / ob uvozu), ZCes-2 cestni varovalni pasovi in PVGIS sončni potencial",
                      "eVRD kulturna dediščina, ETN primerljivi posli in predkupne pravice 212 občin",
                      ...item.featuresSl,
                    ]
                  : item.featuresSl

                return (
                  <div
                    key={item.sku}
                    role="radio"
                    aria-checked={selected}
                    tabIndex={0}
                    onClick={() => {
                      setSelectedConsumerSku(item.sku)
                    }}
                    onKeyDown={(e) => {
                      if (e.key !== "Enter" && e.key !== " ") return
                      e.preventDefault()
                      setSelectedConsumerSku(item.sku)
                    }}
                    className={`gp-price relative flex cursor-pointer flex-col justify-between rounded-2xl border bg-[var(--gp-surface)] p-6 shadow-sm transition ${
                      selected
                        ? "border-[var(--gp-accent-strong)] ring-2 ring-[var(--gp-accent-strong)]/25"
                        : item.highlighted
                          ? "border-[var(--gp-accent)] ring-1 ring-[var(--gp-accent)]/30 hover:border-[var(--gp-accent-strong)]"
                          : "border-[var(--gp-line)] hover:border-[var(--gp-accent)]"
                    }`}
                  >
                    {item.highlighted ? (
                      <span className="absolute -top-3 left-5 rounded-full bg-[var(--gp-accent-strong)] px-3 py-0.5 text-[11px] font-semibold whitespace-nowrap text-[var(--gp-accent-contrast)] shadow-sm">
                        {item.highlightBadgeSl ?? "Najbolj priljubljeno"}
                      </span>
                    ) : null}
                    <div>
                      <h2 className="text-lg font-semibold tracking-tight text-[var(--gp-ink)] md:min-h-[3.5rem]">
                        {item.nameSl}
                      </h2>
                      <p className="gp-num mt-2 text-2xl font-bold text-[var(--gp-ink)]">
                        {formatEur(item.amountEur)}{" "}
                        <span className="text-sm font-normal text-[var(--gp-ink-muted)]">
                          {isApartmentCheckout ? "/ stanovanje" : "/ parcelo"}
                        </span>
                      </p>
                      <ul className="mt-4 list-none space-y-2 text-sm text-[var(--gp-ink-muted)]">
                        {featuresToShow.map((feat) => (
                          <li key={feat} className="flex items-start gap-2">
                            <Check
                              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gp-positive-soft-fg)]"
                              aria-hidden="true"
                            />
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <Link
                      href={`/?sku=${item.sku}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        trackUmamiEvent("pricing_plan_click", {
                          tab: "zasebniki",
                          sku: item.sku,
                          billing_cycle: "one_time",
                        })
                      }}
                      className={`mt-6 inline-flex justify-center rounded-full px-4 py-2 text-sm font-semibold transition ${
                        item.highlighted
                          ? "bg-[var(--gp-accent-strong)] text-[var(--gp-accent-contrast)] hover:bg-[var(--gp-accent)]"
                          : "border border-[var(--gp-line-control)] bg-[var(--gp-bg)] text-[var(--gp-ink)] hover:border-[var(--gp-accent)]"
                      }`}
                    >
                      Izberite na zemljevidu
                    </Link>
                    <button
                      type="button"
                      onClick={handleOpenMatrix}
                      className="mt-2.5 self-center text-xs font-medium text-[var(--gp-ink-muted)] underline-offset-4 transition hover:text-[var(--gp-accent)] hover:underline"
                    >
                      Podrobna primerjava ↓
                    </button>
                  </div>
                )
              })}
            </div>

            {dxfOnlyItem ? (
              <div className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5 shadow-sm">
                <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                  <div className="space-y-1">
                    <p className="font-mono text-[11px] font-semibold tracking-wide text-[var(--gp-ink-muted)] uppercase">
                      Za projektante in geodete
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold text-[var(--gp-ink)]">
                        {dxfOnlyItem.nameSl}
                      </h3>
                      <span className="gp-num rounded-full border border-[var(--gp-line)] bg-[var(--gp-bg)] px-2.5 py-0.5 text-xs font-bold text-[var(--gp-ink)]">
                        {formatEur(dxfOnlyItem.amountEur)} / parcelo
                      </span>
                    </div>
                    <p className="text-xs text-[var(--gp-ink-muted)]">
                      {dxfOnlyItem.featuresSl.join(" · ")}
                    </p>
                  </div>
                  <Link
                    href={`/?sku=${dxfOnlyItem.sku}`}
                    onClick={() => {
                      trackUmamiEvent("pricing_plan_click", {
                        tab: "zasebniki",
                        sku: dxfOnlyItem.sku,
                        billing_cycle: "one_time",
                      })
                    }}
                    className="inline-flex shrink-0 justify-center rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-5 py-2 text-sm font-semibold text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)]"
                  >
                    Izberite na zemljevidu
                  </Link>
                </div>
              </div>
            ) : null}

            <CenikComparisonMatrix
              tab="zasebniki"
              expanded={matrixExpanded}
              onToggle={handleToggleMatrix}
            />

            <div className="mt-6 flex flex-wrap items-center justify-center gap-3 text-xs text-[var(--gp-ink-muted)]">
              <span>Vas zanima, kako izgleda plačljivo poročilo?</span>
              <a
                href="/api/sample-pdf"
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  trackUmamiEvent("free_report_download", {
                    source: "cenik",
                    type: "sample_pdf",
                  })
                }}
                className="inline-flex items-center rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-3.5 py-1.5 font-semibold text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)] hover:text-[var(--gp-accent)]"
              >
                Primer poročila (PDF)
              </a>
            </div>
          </section>
        ) : (
          <div
            role="tabpanel"
            aria-label="Cenik za podjetja"
            className="space-y-8"
          >
            <div className="flex justify-center">
              <div
                role="group"
                aria-label="Obračunsko obdobje"
                className="inline-flex items-center gap-1 rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-1"
              >
                <button
                  type="button"
                  aria-pressed={billingCycle === "monthly"}
                  onClick={() => {
                    setBillingCycle("monthly")
                  }}
                  className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                    billingCycle === "monthly"
                      ? "bg-[var(--gp-surface)] text-[var(--gp-ink)] shadow-sm"
                      : "text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
                  }`}
                >
                  Mesečni obračun
                </button>
                <button
                  type="button"
                  aria-pressed={billingCycle === "annual"}
                  onClick={() => {
                    setBillingCycle("annual")
                  }}
                  className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                    billingCycle === "annual"
                      ? "bg-[var(--gp-surface)] text-[var(--gp-ink)] shadow-sm"
                      : "text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
                  }`}
                >
                  Letni obračun (-20 %)
                </button>
              </div>
            </div>

            <section
              role="radiogroup"
              aria-label="Poslovni paketi"
              className="grid grid-cols-1 gap-6 pt-3 md:grid-cols-3"
            >
              {sortedBusinessPlans.map((item) => {
                const selected = selectedBusinessSku === item.sku
                const effectiveMonthlyEur =
                  billingCycle === "annual"
                    ? (item.annualMonthlyEur ?? item.amountEur)
                    : item.amountEur
                const basePlanName = item.nameSl.replace(
                  /\s*\((mesečno|letno)\)$/i,
                  ""
                )
                const planDisplayName =
                  billingCycle === "annual"
                    ? `${basePlanName} (letno)`
                    : `${basePlanName} (mesečno)`
                const b2bOrderHref = `/narocilo/b2b?plan=${item.sku}${
                  billingCycle === "annual" ? "&billing=annual" : ""
                }`

                return (
                  <div
                    key={item.sku}
                    role="radio"
                    aria-checked={selected}
                    tabIndex={0}
                    onClick={() => {
                      setSelectedBusinessSku(item.sku)
                    }}
                    onKeyDown={(e) => {
                      if (e.key !== "Enter" && e.key !== " ") return
                      e.preventDefault()
                      setSelectedBusinessSku(item.sku)
                    }}
                    className={`gp-price relative flex cursor-pointer flex-col justify-between rounded-2xl border bg-[var(--gp-surface)] p-6 shadow-sm transition ${
                      selected
                        ? "border-[var(--gp-accent-strong)] ring-2 ring-[var(--gp-accent-strong)]/25"
                        : item.highlighted
                          ? "border-[var(--gp-accent)] ring-1 ring-[var(--gp-accent)]/30 hover:border-[var(--gp-accent-strong)]"
                          : "border-[var(--gp-line)] hover:border-[var(--gp-accent)]"
                    }`}
                  >
                    {item.highlighted ? (
                      <span className="absolute -top-3 left-5 rounded-full bg-[var(--gp-accent-strong)] px-3 py-0.5 text-[11px] font-semibold whitespace-nowrap text-[var(--gp-accent-contrast)] shadow-sm">
                        Najbolj priljubljeno
                      </span>
                    ) : null}
                    <div>
                      <h2 className="text-lg font-semibold tracking-tight text-[var(--gp-ink)]">
                        {planDisplayName}
                      </h2>
                      <p className="gp-num mt-2 text-2xl font-bold text-[var(--gp-ink)]">
                        {formatEur(effectiveMonthlyEur)}{" "}
                        <span className="text-sm font-normal text-[var(--gp-ink-muted)]">
                          / mesec
                        </span>
                      </p>
                      {item.annualMonthlyEur ? (
                        <p className="mt-0.5 text-xs text-[var(--gp-ink-muted)]">
                          {billingCycle === "annual"
                            ? `Letno plačilo ${formatEur(item.annualMonthlyEur * 12)} (prihranek 20 %)`
                            : `${formatEur(item.annualMonthlyEur)} / mesec pri letnem obračunu`}
                        </p>
                      ) : null}
                      <ul className="mt-4 list-none space-y-2 text-sm text-[var(--gp-ink-muted)]">
                        {item.featuresSl.map((feat) => (
                          <li key={feat} className="flex items-start gap-2">
                            <Check
                              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gp-positive-soft-fg)]"
                              aria-hidden="true"
                            />
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <Link
                      href={b2bOrderHref}
                      onClick={(e) => {
                        e.stopPropagation()
                        trackUmamiEvent("pricing_plan_click", {
                          tab: "podjetja",
                          sku: item.sku,
                          billing_cycle: billingCycle,
                        })
                      }}
                      className={`mt-6 inline-flex justify-center rounded-full px-4 py-2 text-sm font-semibold transition ${
                        item.highlighted
                          ? "bg-[var(--gp-accent-strong)] text-[var(--gp-accent-contrast)] hover:bg-[var(--gp-accent)]"
                          : "border border-[var(--gp-line-control)] bg-[var(--gp-bg)] text-[var(--gp-ink)] hover:border-[var(--gp-accent)]"
                      }`}
                    >
                      Izberite {planDisplayName}
                    </Link>
                    <button
                      type="button"
                      onClick={handleOpenMatrix}
                      className="mt-2.5 self-center text-xs font-medium text-[var(--gp-ink-muted)] underline-offset-4 transition hover:text-[var(--gp-accent)] hover:underline"
                    >
                      Podrobna primerjava ↓
                    </button>
                  </div>
                )
              })}
            </section>

            <CenikComparisonMatrix
              tab="podjetja"
              expanded={matrixExpanded}
              onToggle={handleToggleMatrix}
            />

            {sortedCreditPacks.length > 0 ? (
              <div className="space-y-4 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-6">
                <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
                  <div>
                    <p className="font-mono text-xs font-semibold tracking-wide text-[var(--gp-accent)] uppercase">
                      Projektna zaloga · Enkraten nakup
                    </p>
                    <h2 className="text-lg font-bold text-[var(--gp-ink)]">
                      Zaloga paketov brez naročnine (veljavnost 12 mesecev)
                    </h2>
                    <p className="text-sm text-[var(--gp-ink-muted)]">
                      Idealno za projektante, vlagatelje in večje projekte:
                      enoten račun ob nakupu, dobroimetje pa porabite kadarkoli
                      v 12 mesecih od plačila.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {sortedCreditPacks.map((pack) => (
                    <div
                      key={pack.sku}
                      data-price-version-id={pack.priceVersionId ?? undefined}
                      className={`flex flex-col justify-between rounded-xl border bg-[var(--gp-surface)] p-5 shadow-sm ${
                        pack.highlighted
                          ? "border-[var(--gp-accent)]"
                          : "border-[var(--gp-line)]"
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-base font-semibold text-[var(--gp-ink)]">
                            {pack.nameSl}
                          </h3>
                          {pack.highlighted ? (
                            <span className="shrink-0 rounded-full bg-[var(--gp-accent-strong)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--gp-accent-contrast)]">
                              {pack.highlightBadgeSl ?? "Najboljša vrednost"}
                            </span>
                          ) : null}
                        </div>
                        <p className="gp-num mt-2 text-2xl font-bold text-[var(--gp-ink)]">
                          {formatEur(pack.amountEur)}{" "}
                          <span className="text-xs font-normal text-[var(--gp-ink-muted)]">
                            / enkratno · enoten račun
                          </span>
                        </p>
                        <ul className="mt-3 list-none space-y-1.5 text-sm text-[var(--gp-ink-muted)]">
                          {pack.featuresSl.map((feat) => (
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
                        href={`/narocilo/b2b?plan=${pack.sku}`}
                        onClick={() => {
                          trackUmamiEvent("pricing_plan_click", {
                            tab: "podjetja",
                            sku: pack.sku,
                            billing_cycle: "one_time",
                          })
                        }}
                        className="mt-5 inline-flex justify-center rounded-full bg-[var(--gp-accent-strong)] px-4 py-2 text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)]"
                      >
                        Kupite projektno zalogo
                      </Link>
                    </div>
                  ))}
                </div>

                <p className="text-xs text-[var(--gp-ink-muted)]">
                  Poraba kreditov:{" "}
                  <strong className="font-semibold text-[var(--gp-ink)]">
                    1 kredit
                  </strong>{" "}
                  = Celoten paket (PDF, DXF, GPKG) ·{" "}
                  <strong className="font-semibold text-[var(--gp-ink)]">
                    2 kredita
                  </strong>{" "}
                  = Celoten paket z globinskim OPN (ali{" "}
                  <strong className="font-semibold text-[var(--gp-ink)]">
                    +1 kredit
                  </strong>{" "}
                  za nadgradnjo obstoječega). Posamični nakup paketa z
                  globinskim OPN ostaja{" "}
                  <strong className="font-semibold text-[var(--gp-ink)]">
                    39,90 €
                  </strong>
                  , naročniški paket za ekipe (
                  <strong className="font-semibold text-[var(--gp-ink)]">
                    Pro+ / Studio
                  </strong>
                  ) ali{" "}
                  <Link
                    href="/ponudba-po-meri"
                    className="font-semibold text-[var(--gp-accent)] underline underline-offset-4 hover:opacity-90"
                  >
                    ponudbo po meri
                  </Link>
                  .
                </p>
              </div>
            ) : null}

            <section className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm">
              <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-mono text-xs font-semibold tracking-wide text-[var(--gp-accent)] uppercase">
                      PONUDBA PO MERI
                    </p>
                    <span className="rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--gp-ink)]">
                      Letna licenca
                    </span>
                  </div>
                  <h2 className="text-lg font-bold text-[var(--gp-ink)]">
                    Ponudba po meri za ekipe in ustanove
                  </h2>
                  <p className="text-sm text-[var(--gp-ink-muted)]">
                    Potrebujete več kot 5 uporabnikov, višje kvote, letno
                    pogodbo ali e-Račun? Prilagojeno za podjetja in strokovne
                    ekipe ter občine in javni sektor — z možnostjo evidenčnega
                    naročila (ZJN-3 &lt; 10.000 €/leto) in UJP B2G e-Računa.
                  </p>
                  <p className="text-xs text-[var(--gp-ink-muted)]">
                    Vključuje vse preverjene uradne evidence (GURS KN, EV, EMV,
                    ETN, OPN/NRP, DRSV/GeoZS/ZVKD, ZKGJI) z navedbo vira in
                    datuma stanja.
                  </p>
                </div>
                <Link
                  href="/ponudba-po-meri"
                  className="inline-flex shrink-0 justify-center rounded-full bg-[var(--gp-accent-strong)] px-5 py-2.5 text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)]"
                >
                  Spoznajte ponudbo po meri
                </Link>
              </div>
            </section>

            <section className="flex flex-col justify-between gap-4 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-5 text-sm text-[var(--gp-ink-muted)] sm:flex-row sm:items-center">
              <div className="space-y-1">
                <p className="font-semibold text-[var(--gp-ink)]">
                  Predplačniški zakup in načini plačila za podjetja
                </p>
                <p>{PREPAID_PRO_SEPA_OPTION.noteSl}</p>
                <p className="text-xs">
                  Podpiramo kartično plačilo (Stripe) ter SEPA nakazilo na račun
                  podjetja s 15-dnevnim rokom plačila.
                </p>
              </div>
              <Link
                href={`/racun?plan=${PREPAID_PRO_SEPA_OPTION.sku}`}
                className="inline-flex shrink-0 justify-center rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-4 py-2 text-xs font-semibold text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)]"
              >
                Naročite 6-mesečni Pro
              </Link>
            </section>
          </div>
        )}

        <p className="text-center text-xs text-[var(--gp-ink-muted)]">
          {nonVatLabel}{" "}
          <Link
            href="/kako-deluje#kaj-tocno-dobim"
            className="font-semibold text-[var(--gp-accent)] underline underline-offset-4 hover:opacity-90"
          >
            Kaj točno dobim? (pregled registrov)
          </Link>
        </p>
      </div>
      <MarcomFooter />
    </div>
  )
}
