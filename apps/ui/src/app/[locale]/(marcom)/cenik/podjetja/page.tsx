import { NON_VAT_PRICE_LABEL } from "@itservant/mod-ops"
import { Check } from "lucide-react"
import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { Logo } from "@/components/brand/Logo"
import { ThemeToggle } from "@/components/theme/ThemeToggle"
import { formatEur } from "@/lib/format-si"
import { Link } from "@/lib/navigation"
import { loadActivePricingSegment } from "@/lib/pricing-loader"

import { PricingSegmentSwitch } from "../_components/PricingSegmentSwitch"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Cenik za podjetja | geopodatki.si",
  description:
    "Mesečni paketi Pro, Pro+, Studio ter paketi kreditov za geodete, arhitekte in agencije. Cena je končna.",
}

export default async function CenikPodjetjaPage({
  params,
}: {
  params: Promise<{ locale: Locale }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  const [plans, credits] = await Promise.all([
    loadActivePricingSegment("business"),
    loadActivePricingSegment("credits"),
  ])

  return (
    <div className="min-h-screen bg-[var(--gp-bg)] px-4 py-8 text-[var(--gp-ink)] sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl space-y-8">
        <header className="gp-nav sticky top-4 z-30 mx-auto flex w-full max-w-6xl items-center justify-between rounded-full border border-[var(--gp-line)] bg-[var(--gp-nav-bg)] px-5 py-2.5 shadow-[var(--gp-nav-shadow)] backdrop-blur-md">
          <Link href="/" className="inline-flex items-center">
            <Logo wordmarkPx={27} />
          </Link>
          <ThemeToggle />
        </header>

        <div className="flex flex-wrap items-end justify-between gap-4 pt-2">
          <div>
            <h1 className="text-[clamp(2rem,4vw,3rem)] font-extrabold tracking-[-0.025em]">
              Cenik za podjetja
            </h1>
            <p className="mt-1 text-base text-[var(--gp-ink-muted)]">
              Letna naročnina = 10 × mesečna cena (2 meseca brezplačno).{" "}
              {NON_VAT_PRICE_LABEL}
            </p>
          </div>
          <PricingSegmentSwitch active="podjetja" />
        </div>

        <section className="grid gap-4 md:grid-cols-3">
          {plans.map((item) => (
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
                  {NON_VAT_PRICE_LABEL}
                </p>
                <ul className="mt-4 space-y-2 text-[14px] text-[var(--gp-ink-muted)]">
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
            {credits.map((item) => (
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
                    {NON_VAT_PRICE_LABEL}
                  </p>
                  <ul className="mt-3 space-y-1.5 text-[14px] text-[var(--gp-ink-muted)]">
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
    </div>
  )
}
