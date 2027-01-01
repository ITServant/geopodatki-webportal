import { BookOpen, Info } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { GZ1C_LEGISLATIVE_STATUS_NOTICE_SL } from "@/lib/gz1c-notice"
import { LEGALIZACIJA_FAQ_ITEMS } from "@/lib/legalizacija-faq"
import { safeJsonLd } from "@/lib/safe-json-ld"

import { Gz1cAlertForm } from "./_components/Gz1cAlertForm"
import { LegalizacijaWizard } from "./_components/LegalizacijaWizard"

export const dynamic = "force-static"

const SITE_URL = "https://geopodatki.si"
const PAGE_URL = `${SITE_URL}/legalizacija`

export const metadata: Metadata = {
  title:
    "Preverjanje pred legalizacijo (GZ-1 / GZ-1B in novela GZ-1C) | geopodatki.si",
  description:
    "Brezplačno predpreverjanje zemljišča za legalizacijo stavb: status vpisa v kataster nepremičnin, verjetni mnenjedajalci, aktivna pot po GZ-1 / GZ-1B in obvestilo ob uveljavitvi GZ-1C.",
  alternates: {
    canonical: PAGE_URL,
  },
  openGraph: {
    title:
      "Preverjanje pred legalizacijo (GZ-1 / GZ-1B in novela GZ-1C) | geopodatki.si",
    description:
      "Brezplačno preverite vpis stavb v kataster nepremičnin, mnenjedajalce in priporočene korake za lastnika, geodeta in projektanta.",
    url: PAGE_URL,
    siteName: "geopodatki.si",
    locale: "sl_SI",
    type: "website",
    images: [
      {
        url: `/api/og?title=${encodeURIComponent("Preverjanje pred legalizacijo (GZ-1 / GZ-1B / GZ-1C)")}`,
        width: 1200,
        height: 630,
        alt: "Preverjanje pred legalizacijo | geopodatki.si",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title:
      "Preverjanje pred legalizacijo (GZ-1 / GZ-1B in GZ-1C) | geopodatki.si",
    description:
      "Brezplačna triaža zemljišča pred legalizacijo objekta in prijava na obvestilo ob uveljavitvi uredbe GZ-1C.",
  },
}

export default async function LegalizacijaPage({
  params,
}: {
  params: Promise<{ locale: Locale }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: LEGALIZACIJA_FAQ_ITEMS.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  }

  return (
    <div className="min-h-screen bg-[var(--gp-bg)] text-[var(--gp-ink)]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(faqJsonLd) }}
      />
      <MarcomHeader />

      <main className="mx-auto w-full max-w-[1440px] space-y-8 px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
        <header className="space-y-4">
          <p className="text-xs font-bold tracking-widest text-[var(--gp-accent)] uppercase">
            Brezplačno orodje za lastnike, geodete in projektante
          </p>
          <h1 className="text-3xl font-extrabold tracking-tight text-[var(--gp-ink)] sm:text-4xl">
            Predpreverjanje zemljišča pred legalizacijo
          </h1>
          <p className="max-w-3xl text-base leading-relaxed text-[var(--gp-ink-muted)]">
            V treh kratkih korakih preverite, ali so stavbe na vašem zemljišču
            vpisane v kataster nepremičnin, kateri mnenjedajalci so verjetno
            vključeni in katera pot velja po GZ-1 / GZ-1B.
          </p>

          <div className="flex items-start gap-2.5 rounded-xl border border-[var(--gp-accent)]/30 bg-[var(--gp-accent-soft)] p-4 text-xs leading-relaxed text-[var(--gp-ink)]">
            <Info
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gp-accent)]"
              aria-hidden="true"
            />
            <p>{GZ1C_LEGISLATIVE_STATUS_NOTICE_SL}</p>
          </div>
        </header>

        <LegalizacijaWizard />

        <Gz1cAlertForm />

        <section
          aria-label="Sorodni vodniki o legalizaciji"
          className="grid gap-4 sm:grid-cols-2"
        >
          <Link
            href="/vodnik/preverjanje-pred-legalizacijo-gz-1c"
            className="group rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5 transition hover:border-[var(--gp-accent)]/50"
          >
            <p className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--gp-accent)]">
              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
              Vodnik
            </p>
            <h2 className="mt-1.5 text-base font-bold text-[var(--gp-ink)] group-hover:text-[var(--gp-accent)]">
              Preverjanje pred legalizacijo (GZ-1C)
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[var(--gp-ink-muted)]">
              Kaj preveriti na zemljišču, preden naročite geodetski elaborat ali
              vlogo za legalizacijo.
            </p>
          </Link>

          <Link
            href="/vodnik/legalizacija-gz-1c"
            className="group rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5 transition hover:border-[var(--gp-accent)]/50"
          >
            <p className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--gp-accent)]">
              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
              Vodnik
            </p>
            <h2 className="mt-1.5 text-base font-bold text-[var(--gp-ink)] group-hover:text-[var(--gp-accent)]">
              Legalizacija po GZ-1, GZ-1B in noveli GZ-1C
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[var(--gp-ink-muted)]">
              Pregled rokov, dokazil, mnenjedajalcev in razlik med veljavnimi
              pravili in novelo GZ-1C.
            </p>
          </Link>
        </section>

        <section
          aria-label="Pogosta vprašanja o legalizaciji"
          className="space-y-4 border-t border-[var(--gp-line)] pt-8"
        >
          <h2 className="text-xl font-bold text-[var(--gp-ink)]">
            Pogosta vprašanja
          </h2>
          <div className="space-y-3">
            {LEGALIZACIJA_FAQ_ITEMS.map((item) => (
              <details
                key={item.question}
                className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-4"
              >
                <summary className="cursor-pointer text-sm font-bold text-[var(--gp-ink)]">
                  {item.question}
                </summary>
                <p className="mt-2 text-sm leading-relaxed text-[var(--gp-ink-muted)]">
                  {item.answer}
                </p>
              </details>
            ))}
          </div>
        </section>
      </main>

      <MarcomFooter />
    </div>
  )
}
