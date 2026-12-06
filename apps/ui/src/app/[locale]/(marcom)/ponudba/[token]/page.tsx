import { NON_VAT_PRICE_LABEL } from "@itservant/mod-ops"
import type { Metadata } from "next"
import { notFound } from "next/navigation"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { Logo } from "@/components/brand/Logo"
import { ThemeToggle } from "@/components/theme/ThemeToggle"
import { formatDateSI, formatEur } from "@/lib/format-si"
import { Link } from "@/lib/navigation"
import { loadOfferByToken } from "@/lib/pricing-loader"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Ponudba po meri | geopodatki.si",
  robots: { index: false, follow: false },
}

const OFFER_STATUS_LABELS: Record<string, string> = {
  draft: "Osnutek",
  sent: "Poslano",
  accepted: "Sprejeto",
  expired: "Poteklo",
}

export default async function PonudbaTokenPage({
  params,
}: {
  params: Promise<{ locale: Locale; token: string }>
}) {
  const { locale, token } = await params
  setRequestLocale(locale)

  const offer = await loadOfferByToken(token)
  if (!offer) {
    notFound()
  }

  const totalEur = offer.lines.reduce(
    (sum, l) => sum + l.quantity * l.unitAmountEur,
    0
  )

  return (
    <div className="min-h-screen bg-[var(--gp-bg)] px-4 py-8 text-[var(--gp-ink)] sm:px-6 lg:px-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <header className="gp-nav sticky top-4 z-30 mx-auto flex w-full max-w-6xl items-center justify-between rounded-full border border-[var(--gp-line)] bg-[var(--gp-nav-bg)] px-5 py-2.5 shadow-[var(--gp-nav-shadow)] backdrop-blur-md">
          <Link href="/" className="inline-flex items-center">
            <Logo wordmarkPx={27} />
          </Link>
          <ThemeToggle />
        </header>

        <div className="pt-2">
          <p className="font-mono text-xs text-[var(--gp-ink-muted)] uppercase">
            Ponudba #{offer.token} · Status:{" "}
            {OFFER_STATUS_LABELS[offer.status] ?? offer.status}
          </p>
          <h1 className="mt-1 text-[clamp(1.75rem,3.6vw,2.5rem)] font-extrabold">
            {offer.companyName ?? "Ponudba po meri"}
          </h1>
          <p className="text-sm text-[var(--gp-ink-muted)]">
            Veljavno do: {formatDateSI(new Date(offer.validUntil))}
          </p>
        </div>

        <section className="gp-price space-y-4 rounded-[12px] border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6">
          <ul className="divide-y divide-[var(--gp-line)]">
            {offer.lines.map((line) => (
              <li
                key={line.sku}
                className="flex items-start justify-between gap-4 py-3"
              >
                <div>
                  <p className="font-semibold text-[var(--gp-ink)]">
                    {line.nameSl} × {line.quantity}
                  </p>
                  {line.customNote ? (
                    <p className="text-xs text-[var(--gp-ink-muted)]">
                      {line.customNote}
                    </p>
                  ) : null}
                </div>
                <p className="gp-num font-bold text-[var(--gp-ink)]">
                  {formatEur(line.quantity * line.unitAmountEur)}
                </p>
              </li>
            ))}
          </ul>

          <div className="border-t border-[var(--gp-line)] pt-4">
            <div className="flex items-baseline justify-between">
              <span className="text-sm font-semibold">Skupaj za plačilo</span>
              <span className="gp-num text-3xl font-bold text-[var(--gp-ink)]">
                {formatEur(totalEur)}
              </span>
            </div>
            <p className="mt-1 text-[13px] text-[var(--gp-ink-muted)]">
              {NON_VAT_PRICE_LABEL} Način plačila: nakazilo na TRR (rok 15 dni)
              ali kartica.
            </p>
          </div>
        </section>
      </div>
    </div>
  )
}
