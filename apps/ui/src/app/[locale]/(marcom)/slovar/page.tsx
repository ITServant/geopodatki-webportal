import { ArrowLeft, BookOpen } from "lucide-react"
import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { Link } from "@/lib/navigation"
import { safeJsonLd } from "@/lib/safe-json-ld"
import { SLOVAR_TERMS } from "@/lib/slovar-terms"

import { SlovarClient } from "./_components/SlovarClient"

export const metadata: Metadata = {
  title:
    "Slovar katastrskih, prostorskih in nepremičninskih pojmov | geopodatki.si",
  description:
    "Razumljive razlage kratic in izrazov v katastru nepremičnin in prostorskem načrtovanju: FZ, FI, BTP, EUP, OPN, ZKatN, DRSV, GeoZS, eVRD, ETN, ZVEtL in eZK.",
  openGraph: {
    title:
      "Slovar katastrskih, prostorskih in nepremičninskih pojmov | geopodatki.si",
    description:
      "Razumljive razlage kratic in pojmov pri nakupu parcele, hiše ali stanovanja, projektiranju in legalizaciji objektov.",
    url: "https://geopodatki.si/slovar",
    type: "website",
  },
}

export default async function SlovarPage({
  params,
}: {
  params: Promise<{ locale: Locale }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "DefinedTermSet",
    name: "Slovar prostorskih in katastrskih pojmov geopodatki.si",
    inLanguage: "sl",
    url: "https://geopodatki.si/slovar",
    hasDefinedTerm: SLOVAR_TERMS.map((item) => ({
      "@type": "DefinedTerm",
      name: item.title,
      termCode: item.term,
      description: item.summary,
      url: `https://geopodatki.si/slovar#${item.id}`,
    })),
  }

  return (
    <div className="min-h-screen bg-[var(--gp-bg)] text-[var(--gp-ink)]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }}
      />
      <MarcomHeader />
      <main className="mx-auto max-w-[1440px] space-y-8 px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--gp-accent)] hover:underline"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Nazaj na zemljevid
          </Link>
          <Link
            href="/vodnik"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--gp-ink-muted)] hover:text-[var(--gp-accent)]"
          >
            <BookOpen className="h-4 w-4" aria-hidden="true" />
            Vodniki po predpisih
          </Link>
        </div>

        <header className="max-w-3xl space-y-2">
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            Slovar prostorskih in katastrskih pojmov
          </h1>
          <p className="text-base text-[var(--gp-ink-muted)]">
            Hitre in razumljive razlage kratic ter izrazov, ki jih srečate v
            povzetkih parcel, lokacijskih informacijah, občinskih prostorskih
            načrtih (OPN) in postopkih legalizacije.
          </p>
        </header>

        <SlovarClient />

        <section className="flex flex-col justify-between gap-4 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 sm:flex-row sm:items-center">
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-[var(--gp-ink)]">
              Preverite te kazalnike na svoji parceli
            </h2>
            <p className="text-sm text-[var(--gp-ink-muted)]">
              Vnesite parcelno številko ali naslov na zemljevidu za brezplačen
              katastrski povzetek ali naročite celovito Poročilo o nepremičnini.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/zemljevid"
              className="rounded-xl bg-[var(--gp-accent-strong)] px-4 py-2.5 text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)]"
            >
              Odprite zemljevid
            </Link>
            <Link
              href="/cenik"
              className="rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-4 py-2.5 text-sm font-semibold text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)]"
            >
              Oglejte si cenik
            </Link>
          </div>
        </section>
      </main>
      <MarcomFooter />
    </div>
  )
}
