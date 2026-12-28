import { ArrowLeft, ArrowRight, BookOpen } from "lucide-react"
import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { StatusBadge } from "@/components/elementary/GeoSpecPrimitives"
import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { Link } from "@/lib/navigation"
import { safeJsonLd } from "@/lib/safe-json-ld"

export const metadata: Metadata = {
  title:
    "Vodnik po katastru, prostorskih predpisih in nakupu nepremičnin | geopodatki.si",
  description:
    "Strokovni vodiči za preverjanje parcele, hiše ali stanovanja pred nakupom: ureditev meje, legalizacija objektov, poplavna in plazovita območja, kulturna dediščina eVRD in vpogled v eZK.",
  alternates: {
    canonical: "https://geopodatki.si/vodnik",
  },
}

const VODNIK_GUIDES = [
  {
    slug: "poplavna-nevarnost-plazovitost-vvo-in-obcinski-opn",
    title:
      "Poplavna nevarnost, plazovitost (GeoZS), vodovarstvena območja in občinski OPN: kaj preveriti pred nakupom parcele",
    description:
      "Praktičen vodnik za razumevanje slojev DRSV (Q10/Q100/Q500, VVO, priobalna zemljišča ZV-1), terensko preverjenih plazov GeoZS ter določil občinskih prostorskih načrtov (OPN).",
    updatedAt: "12. 12. 2026",
  },
  {
    slug: "kako-brati-povzetek",
    title: "Kako brati brezplačni povzetek parcele in PDF",
    description:
      "Razlaga uradne in geometrijske površine, odstopanja nad 1 %, faktorja zazidanosti (FZ), oranžne črtkane skice največjega včrtanega pravokotnika ter namenske in dejanske rabe.",
    updatedAt: "12. 12. 2026",
  },
  {
    slug: "urejena-meja-in-odstopanje-povrsine",
    title: "Urejena meja in odstopanje površine parcele",
    description:
      "Zakaj se uradna površina v katastru razlikuje od geometrijske površine, kaj pomeni urejena meja in kdaj je priporočljiva geodetska izmera.",
    updatedAt: "12. 12. 2026",
  },
  {
    slug: "preverjanje-pred-legalizacijo-gz-1c",
    title:
      "Preverjanje nepremičnine pred legalizacijo: kataster, OPN in mnenjedajalci",
    description:
      "Praktični kontrolni seznam treh ključnih sklopov, ki jih morate preveriti v katastru nepremičnin, občinskem prostorskem načrtu (OPN) in pri mnenjedajalcih pred vložitvijo zahteve.",
    updatedAt: "12. 12. 2026",
  },
  {
    slug: "legalizacija-gz-1c",
    title:
      "Pravni okvir legalizacije objektov daljšega obstoja po Gradbenem zakonu",
    description:
      "Pregled veljavne zakonodaje za legalizacijo objektov po Gradbenem zakonu (150. člen GZ-1, novela GZ-1B ter ureditev objektov daljšega obstoja), razredov dokazil in preverjanja odtisa pravil.",
    updatedAt: "12. 12. 2026",
  },
  {
    slug: "zakaj-ne-prikazujemo-lastnikov-ezk",
    title: "Zakaj ne prikazujemo lastnikov parcel in kako jih preverite v eZK",
    description:
      "Pojasnilo glede varstva osebnih podatkov (GDPR in ZVOP-2), povezovanja parcel prek uradne katastrske evidence stavb ter navodila za brezplačni vpogled v eZK.",
    updatedAt: "12. 12. 2026",
  },
  {
    slug: "kompozitni-indeksi-in-odprti-podatki",
    title: "Kompozitni indeksi (0–100) in odprti prostorski podatki",
    description:
      "Javno objavljene formule in uteži za Gradbeni potencial, Komunalno opremljenost in Okoljsko varnost ter pojasnilo ETN (n ≥ 5, CC BY 4.0), priključnih pasov ZKGJI, ZCes-2, PVGIS v5.3, EIz in LiDAR virov.",
    updatedAt: "13. 12. 2026",
  },
  {
    slug: "nakup-stanovanja-v-bloku-etn-zvetl-prenova-in-potresna-varnost",
    title:
      "Kaj preveriti pred nakupom stanovanja v bloku (ETN, ZVEtL, prenova in potresna varnost)",
    description:
      "Praktični vodnik za kupce etažne lastnine: uporabna površina stanovanja in prostorov, 4 pogoji za ZVEtL, obnove ovoja, EIz, hrup ARSO, potresne ere in 3-stopenjski ETN razponi.",
    updatedAt: "14. 12. 2026",
  },
  {
    slug: "gradnja-prenova-in-predkupna-pravica-zvkd-evrd",
    title:
      "Gradnja, prenova in predkupna pravica na območju kulturne dediščine (ZVKD in eVRD)",
    description:
      "Razlika med kulturnim spomenikom in vplivnim območjem (EŠD), obvezni mnenjedajalci ZVKD ter zakonita predkupna pravica po ZVKD-1, ZUreP-3, ZKZ in ZG.",
    updatedAt: "14. 12. 2026",
  },
  {
    slug: "primer-nakup-hise-parcele-poplave-vvo-ev361-eiz",
    title:
      "Primer uporabe: nakup hiše ali parcele (poplave, VVO, EV 361 in EIz)",
    description:
      "Praktični vodnik, kako kupec pred podpisom are na enem mestu preveri poplavno nevarnost, VVO, ločeni vrednosti EV 361 za zemljišče in stavbo ter energetsko izkaznico MOPE EIz.",
    updatedAt: "28. 12. 2026",
  },
  {
    slug: "primer-predpreverjanje-legalizacije-gz1-gz1b-gz1c",
    title:
      "Primer uporabe: predpreverjanje legalizacije po GZ-1, GZ-1B in GZ-1C",
    description:
      "Kako lastnik starejše stavbe ali prizidka pred naročilom geodeta preveri evidentiranost v GURS KN, varstvene režime in verjetne mnenjedajalce.",
    updatedAt: "28. 12. 2026",
  },
  {
    slug: "primer-arhitekt-geodet-agencija-dxf-gpkg-pro-plus",
    title: "Primer uporabe: arhitekt, geodet ali agencija (DXF, GPKG in Pro+)",
    description:
      "Kako projektantski biro ali nepremičninska agencija uporabi DXF/GPKG v EPSG:3794, globinski OPN in belo oznako (Pro+ / Studio) za hitrejšo pripravo ponudb.",
    updatedAt: "28. 12. 2026",
  },
] as const

export default async function VodnikIndexPage({
  params,
}: {
  params: Promise<{ locale: Locale }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: VODNIK_GUIDES.map((g) => ({
      "@type": "Question",
      name: g.title,
      acceptedAnswer: {
        "@type": "Answer",
        text: g.description,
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
            Praktična pojasnila glede preverjanja parcele pred nakupom, katastra
            nepremičnin (vključno z dejanskimi vnosi KN 155/156/124 in
            statističnim modelom EV 361 / EMV 128 po ZMVN-1 na ref. datum 1. 1.
            2025 vs. realiziranim ETN), varstva osebnih podatkov (ZKN 126 /
            ZVOP-2) ter postopkov po Gradbenem zakonu (GZ-1, GZ-1B in GZ-1C /
            146.a člen).
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {VODNIK_GUIDES.map((doc) => {
            const isCaseStudy = doc.slug.startsWith("primer-")

            return (
              <Link
                key={doc.slug}
                href={`/vodnik/${doc.slug}`}
                className="flex flex-col justify-between rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm transition hover:border-[var(--gp-accent)]"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-2 font-mono text-xs font-semibold text-[var(--gp-accent-strong)] uppercase dark:text-[var(--gp-accent)]">
                      <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                      {isCaseStudy ? "Primer uporabe" : "Vodnik"}
                    </div>
                    {isCaseStudy ? (
                      <StatusBadge variant="case-study">
                        ŠTUDIJA PRIMERA
                      </StatusBadge>
                    ) : null}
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
                  <span className="inline-flex items-center gap-1 font-semibold text-[var(--gp-accent-strong)] dark:text-[var(--gp-accent)]">
                    Preberite
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                </div>
              </Link>
            )
          })}
        </div>

        <section className="space-y-3 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-6">
          <h2 className="text-lg font-bold text-[var(--gp-ink)]">
            Povezani pravni dokumenti in slovar
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Link
              href="/slovar"
              className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-4 text-sm font-semibold hover:border-[var(--gp-accent)]"
            >
              Slovar prostorskih in katastrskih pojmov →
            </Link>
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

        <section className="flex flex-col justify-between gap-4 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 sm:flex-row sm:items-center">
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-[var(--gp-ink)]">
              Preverite svojo parcelo v nekaj sekundah
            </h2>
            <p className="text-sm text-[var(--gp-ink-muted)]">
              Odprite interaktivni zemljevid za brezplačni katastrski povzetek
              ali izberite celovit paket s poročilom in podlogami D96/TM.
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
