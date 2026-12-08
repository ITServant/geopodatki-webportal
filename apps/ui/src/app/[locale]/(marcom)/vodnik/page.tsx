import { ArrowLeft, ArrowRight, BookOpen } from "lucide-react"
import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { Link } from "@/lib/navigation"

export const metadata: Metadata = {
  title: "Vodnik po predpisih in katastru | geopodatki.si",
  description:
    "Strokovni vodiči za preverjanje nepremičnin, ureditev meje, GZ-1C legalizacijo, branje povzetkov in vpogled v eZK.",
}

const VODNIK_GUIDES = [
  {
    slug: "zakaj-ne-prikazujemo-lastnikov-ezk",
    title: "Zakaj ne prikazujemo lastnikov parcel in kako jih preverite v eZK",
    description:
      "Pojasnilo glede varstva osebnih podatkov (GDPR in ZVOP-2), povezovanja parcel prek STAVBE_PARCELE ter navodila za uradni vpogled v Elektronsko zemljiško knjigo (eZK).",
    updatedAt: "7. 12. 2026",
  },
  {
    slug: "kako-brati-povzetek",
    title: "Kako brati brezplačni povzetek parcele in PDF",
    description:
      "Razlaga uradne in geometrijske površine, odstopanja nad 1 %, faktorja zazidanosti (FZ), največjega včrtanega pravokotnika in namenske rabe.",
    updatedAt: "7. 12. 2026",
  },
  {
    slug: "legalizacija-gz-1c",
    title: "Legalizacija objektov po Gradbenem zakonu (GZ-1C)",
    description:
      "Pregled rokov, razredov dokazil in potrebnih mnenjedajalcev za preverjanje možnosti legalizacije obstoječih stavb po GZ-1C.",
    updatedAt: "7. 12. 2026",
  },
  {
    slug: "urejena-meja-in-odstopanje-povrsine",
    title: "Urejena meja in odstopanje površine parcele",
    description:
      "Zakaj se uradna površina v katastru razlikuje od geometrijske površine in kdaj je priporočljiva geodetska ureditev meje.",
    updatedAt: "6. 12. 2026",
  },
  {
    slug: "preverjanje-pred-legalizacijo-gz-1c",
    title: "Preverjanje nepremičnine pred legalizacijo po GZ-1C",
    description:
      "Kaj morate preveriti v katastru nepremičnin, prostorskih aktih OPN in mnenjih mnenjedajalcev pred začetkom postopka legalizacije.",
    updatedAt: "6. 12. 2026",
  },
  {
    slug: "poplavna-nevarnost-plazovitost-vvo-in-obcinski-opn",
    title:
      "Poplavna nevarnost, plazovitost (GeoZS), vodovarstvena območja in občinski OPN: kaj preveriti pred nakupom parcele",
    description:
      "Praktičen vodnik za razumevanje slojev DRSV (Q10/Q100/Q500, VVO, priobalna zemljišča ZV-1), terensko preverjenih plazov GeoZS ter določil občinskih prostorskih načrtov (OPN).",
    updatedAt: "8. 12. 2026",
  },
] as const

export default async function VodnikIndexPage({
  params,
}: {
  params: Promise<{ locale: Locale }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  return (
    <div className="min-h-screen bg-[var(--gp-bg)] text-[var(--gp-ink)]">
      <MarcomHeader />
      <main className="mx-auto max-w-[1440px] space-y-8 px-4 py-8 sm:px-6 lg:px-8">
        <div className="pt-2">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--gp-accent)] hover:underline"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Nazaj na zemljevid
          </Link>
        </div>

        <div className="max-w-3xl space-y-2">
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            Vodnik po predpisih in katastru
          </h1>
          <p className="text-base text-[var(--gp-ink-muted)]">
            Praktična pojasnila glede katastra nepremičnin, urejenosti meje,
            varstva osebnih podatkov ter postopkov po Gradbenem zakonu (GZ-1C).
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {VODNIK_GUIDES.map((doc) => (
            <Link
              key={doc.slug}
              href={`/vodnik/${doc.slug}`}
              className="flex flex-col justify-between rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm transition hover:border-[var(--gp-accent)]"
            >
              <div className="space-y-2">
                <div className="inline-flex items-center gap-2 font-mono text-xs font-semibold text-[var(--gp-accent)] uppercase">
                  <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                  Vodnik
                </div>
                <h2 className="text-lg font-bold text-[var(--gp-ink)]">
                  {doc.title}
                </h2>
                <p className="text-sm leading-relaxed text-[var(--gp-ink-muted)]">
                  {doc.description}
                </p>
              </div>
              <div className="mt-5 flex items-center justify-between text-xs">
                <span className="font-mono text-[var(--gp-ink-muted)]">
                  Posodobljeno: {doc.updatedAt}
                </span>
                <span className="inline-flex items-center gap-1 font-semibold text-[var(--gp-accent)]">
                  Preberite
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              </div>
            </Link>
          ))}
        </div>

        <section className="space-y-3 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-6">
          <h2 className="text-lg font-bold text-[var(--gp-ink)]">
            Povezani pravni dokumenti
          </h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <Link
              href="/pravno/zasebnost"
              className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-4 text-sm font-semibold hover:border-[var(--gp-accent)]"
            >
              Zasebnost (GDPR in ZVOP-2) →
            </Link>
            <Link
              href="/pravno/viri"
              className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-4 text-sm font-semibold hover:border-[var(--gp-accent)]"
            >
              Javni registri in licence CC BY 4.0 →
            </Link>
            <Link
              href="/pravno"
              className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-4 text-sm font-semibold hover:border-[var(--gp-accent)]"
            >
              Pravno središče →
            </Link>
          </div>
        </section>
      </main>
      <MarcomFooter />
    </div>
  )
}
