import fs from "node:fs/promises"
import path from "node:path"

import {
  DEFAULT_LEGALIZATION_REGIMES,
  WAVE_B_PUBLISHED_FORMULAS,
  computeLegalRulesSha256,
} from "@itservant/mod-cadastre"
import { ArrowLeft, ShieldCheck } from "lucide-react"
import type { Metadata } from "next"
import { notFound } from "next/navigation"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { GZ1C_LEGISLATIVE_STATUS_NOTICE_SL } from "@/lib/gz1c-notice"
import { Link } from "@/lib/navigation"
import { renderMdxBlocks } from "@/lib/render-mdx-blocks"
import { safeJsonLd } from "@/lib/safe-json-ld"

const GUIDES_LIST = [
  {
    slug: "poplavna-nevarnost-plazovitost-vvo-in-obcinski-opn",
    title:
      "Poplavna nevarnost, plazovitost (GeoZS), vodovarstvena območja in občinski OPN: kaj preveriti pred nakupom parcele",
    description:
      "Praktičen vodnik za razumevanje slojev DRSV (Q10/Q100/Q500, vodovarstvena območja, priobalna zemljišča po ZV-1), terensko preverjenih plazov GeoZS ter določil občinskih prostorskih načrtov (OPN).",
  },
  {
    slug: "kako-brati-povzetek",
    title: "Kako brati brezplačni povzetek parcele in PDF",
    description:
      "Razlaga uradne in geometrijske površine, odstopanja nad 1 %, faktorja zazidanosti (FZ), oranžne črtkane skice največjega včrtanega pravokotnika ter namenske in dejanske rabe.",
  },
  {
    slug: "urejena-meja-in-odstopanje-povrsine",
    title: "Urejena meja in odstopanje površine parcele",
    description:
      "Zakaj se uradna površina v katastru razlikuje od geometrijske površine, kaj pomeni urejena meja in kdaj je pred nakupom ali gradnjo priporočljiva geodetska izmera.",
  },
  {
    slug: "preverjanje-pred-legalizacijo-gz-1c",
    title:
      "Preverjanje nepremičnine pred legalizacijo: kataster, OPN in mnenjedajalci",
    description:
      "Praktični kontrolni seznam treh ključnih sklopov, ki jih morate preveriti v katastru nepremičnin, občinskem prostorskem načrtu (OPN) in pri mnenjedajalcih pred vložitvijo zahteve za legalizacijo.",
  },
  {
    slug: "legalizacija-gz-1c",
    title:
      "Pravni okvir legalizacije objektov daljšega obstoja po Gradbenem zakonu",
    description:
      "Pregled veljavne zakonodaje za legalizacijo objektov po Gradbenem zakonu (150. člen GZ-1, novela GZ-1B ter ureditev objektov daljšega obstoja), razredov dokazil in preverjanja odtisa pravil.",
  },
  {
    slug: "zakaj-ne-prikazujemo-lastnikov-ezk",
    title: "Zakaj ne prikazujemo lastnikov parcel in kako jih preverite v eZK",
    description:
      "Pojasnilo glede varstva osebnih podatkov (GDPR in ZVOP-2), povezovanja parcel prek uradne katastrske evidence stavb ter natančna navodila za brezplačni vpogled v Elektronsko zemljiško knjigo (eZK).",
  },
  {
    slug: "kompozitni-indeksi-in-odprti-podatki",
    title: "Kompozitni indeksi (0–100) in odprti prostorski podatki",
    description:
      "Javno objavljene formule in uteži za Gradbeni potencial, Komunalno opremljenost in Okoljsko varnost ter pojasnilo ETN (n ≥ 5, CC BY 4.0), priključnih pasov ZKGJI, ZCes-2, PVGIS v5.3, EIz in LiDAR virov.",
  },
  {
    slug: "nakup-stanovanja-v-bloku-etn-zvetl-prenova-in-potresna-varnost",
    title:
      "Kaj preveriti pred nakupom stanovanja v bloku (ETN, ZVEtL, prenova in potresna varnost)",
    description:
      "Praktični vodnik za kupce etažne lastnine: uporabna površina stanovanja in prostorov, 4 pogoji za ZVEtL, obnove ovoja, EIz, hrup ARSO, potresne ere in 3-stopenjski ETN razponi.",
  },
  {
    slug: "gradnja-prenova-in-predkupna-pravica-zvkd-evrd",
    title:
      "Gradnja, prenova in predkupna pravica na območju kulturne dediščine (ZVKD in eVRD)",
    description:
      "Razlika med kulturnim spomenikom in vplivnim območjem (EŠD), obvezni mnenjedajalci ZVKD ter zakonita predkupna pravica po ZVKD-1, ZUreP-3, ZKZ in ZG.",
  },
  {
    slug: "primer-nakup-hise-parcele-poplave-vvo-ev361-eiz",
    title:
      "Primer uporabe: nakup hiše ali parcele (poplave, VVO, EV 361 in EIz)",
    description:
      "Praktični vodnik, kako kupec pred podpisom are na enem mestu preveri poplavno nevarnost, VVO, ločeni vrednosti EV 361 za zemljišče in stavbo ter energetsko izkaznico MOPE EIz.",
  },
  {
    slug: "primer-predpreverjanje-legalizacije-gz1-gz1b-gz1c",
    title:
      "Primer uporabe: predpreverjanje legalizacije po GZ-1, GZ-1B in GZ-1C",
    description:
      "Kako lastnik starejše stavbe ali prizidka pred naročilom geodeta preveri evidentiranost v GURS KN, varstvene režime in verjetne mnenjedajalce.",
  },
  {
    slug: "primer-arhitekt-geodet-agencija-dxf-gpkg-pro-plus",
    title: "Primer uporabe: arhitekt, geodet ali agencija (DXF, GPKG in Pro+)",
    description:
      "Kako projektantski biro ali nepremičninska agencija uporabi DXF/GPKG v EPSG:3794, globinski OPN in belo oznako (Pro+ / Studio) za hitrejšo pripravo ponudb.",
  },
] as const

const GUIDES = new Map(GUIDES_LIST.map((g) => [g.slug, g]))

export function generateStaticParams() {
  return GUIDES_LIST.map((g) => ({ slug: g.slug }))
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const { slug } = await params
  const guide = GUIDES.get(slug as (typeof GUIDES_LIST)[number]["slug"])
  if (!guide) {
    return { title: "Vodnik | geopodatki.si" }
  }

  return {
    title: `${guide.title} | geopodatki.si`,
    description: guide.description,
    alternates: {
      canonical: `https://geopodatki.si/vodnik/${guide.slug}`,
    },
    openGraph: {
      title: `${guide.title} | geopodatki.si`,
      description: guide.description,
      url: `https://geopodatki.si/vodnik/${guide.slug}`,
      type: "article",
      images: [
        {
          url: `/api/og?title=${encodeURIComponent(guide.title)}`,
          width: 1200,
          height: 630,
          alt: guide.title,
        },
      ],
    },
  }
}

export default async function VodnikGuidePage({
  params,
}: {
  params: Promise<{ locale: Locale; slug: string }>
}) {
  const { locale, slug } = await params
  setRequestLocale(locale)

  const guide = GUIDES.get(slug as (typeof GUIDES_LIST)[number]["slug"])
  if (!guide) {
    notFound()
  }

  const mdxPath = path.join(process.cwd(), "content", "vodnik", `${slug}.mdx`)
  let raw = ""
  try {
    raw = await fs.readFile(mdxPath, "utf8")
  } catch {
    notFound()
  }

  const legalRulesHash =
    slug === "legalizacija-gz-1c"
      ? computeLegalRulesSha256(DEFAULT_LEGALIZATION_REGIMES).shortHash
      : null

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        headline: guide.title,
        description: guide.description,
        inLanguage: "sl",
        author: {
          "@type": "Organization",
          name: "ECO-VIVO d.o.o.",
          url: "https://geopodatki.si",
        },
        publisher: {
          "@type": "Organization",
          name: "geopodatki.si",
          url: "https://geopodatki.si",
        },
        mainEntityOfPage: `https://geopodatki.si/vodnik/${slug}`,
      },
      {
        "@type": "FAQPage",
        mainEntity: [
          {
            "@type": "Question",
            name: guide.title,
            acceptedAnswer: {
              "@type": "Answer",
              text: guide.description,
            },
          },
        ],
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: "Domov",
            item: "https://geopodatki.si/",
          },
          {
            "@type": "ListItem",
            position: 2,
            name: "Vodnik",
            item: "https://geopodatki.si/vodnik",
          },
          {
            "@type": "ListItem",
            position: 3,
            name: guide.title,
            item: `https://geopodatki.si/vodnik/${slug}`,
          },
        ],
      },
    ],
  }

  return (
    <div className="min-h-screen bg-[var(--gp-bg)] text-[var(--gp-ink)]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }}
      />
      <MarcomHeader />
      <main className="mx-auto max-w-[1440px] space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <nav
            aria-label="Drobtinice"
            className="flex items-center gap-2 text-xs text-[var(--gp-ink-muted)]"
          >
            <Link href="/" className="hover:text-[var(--gp-accent)]">
              Domov
            </Link>
            <span>/</span>
            <Link href="/vodnik" className="hover:text-[var(--gp-accent)]">
              Vodnik
            </Link>
            <span>/</span>
            <span className="font-semibold text-[var(--gp-ink)]">
              {guide.title}
            </span>
          </nav>

          <div className="flex flex-wrap items-center gap-4 text-sm font-medium">
            <Link
              href="/vodnik"
              className="inline-flex items-center gap-1.5 text-[var(--gp-accent)] hover:underline"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Vsi vodniki
            </Link>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-[var(--gp-ink-muted)] hover:text-[var(--gp-accent)]"
            >
              ← Nazaj na zemljevid
            </Link>
          </div>
        </div>

        <div className="grid gap-8 lg:grid-cols-[280px_1fr]">
          <aside className="min-w-0 space-y-4 lg:sticky lg:top-20 lg:self-start">
            <div className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-4">
              <p className="mb-3 font-mono text-xs font-semibold text-[var(--gp-ink-muted)] uppercase">
                Vodniki
              </p>
              <ul className="list-none space-y-1.5 pl-0 text-sm">
                {GUIDES_LIST.map((item) => {
                  const active = item.slug === slug

                  return (
                    <li key={item.slug} className="min-w-0">
                      <Link
                        href={`/vodnik/${item.slug}`}
                        className={`block rounded-xl px-3 py-2 break-words transition ${
                          active
                            ? "bg-[var(--gp-accent-strong)] font-semibold text-[var(--gp-accent-contrast)]"
                            : "text-[var(--gp-ink-muted)] hover:bg-[var(--gp-surface-muted)] hover:text-[var(--gp-ink)]"
                        }`}
                      >
                        {item.title}
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </div>

            <div className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-4 text-xs">
              <p className="font-semibold text-[var(--gp-ink)]">
                Pravni dokumenti in slovar
              </p>
              <ul className="mt-2 list-none space-y-1.5 pl-0">
                <li className="min-w-0">
                  <Link
                    href="/slovar"
                    className="block font-semibold break-words text-[var(--gp-accent)] hover:underline"
                  >
                    Slovar prostorskih pojmov →
                  </Link>
                </li>
                <li className="min-w-0">
                  <Link
                    href="/pravno/zasebnost"
                    className="block font-semibold break-words text-[var(--gp-accent)] hover:underline"
                  >
                    Zasebnost (GDPR in ZVOP-2) →
                  </Link>
                </li>
                <li className="min-w-0">
                  <Link
                    href="/pravno/viri"
                    className="block font-semibold break-words text-[var(--gp-accent)] hover:underline"
                  >
                    Javni registri in licence →
                  </Link>
                </li>
              </ul>
            </div>
          </aside>

          <article className="min-w-0 space-y-5 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 sm:p-8">
            <header className="space-y-3 border-b border-[var(--gp-line)] pb-5">
              <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
                {guide.title}
              </h1>
              <p className="text-base text-[var(--gp-ink-muted)]">
                {guide.description}
              </p>
              {legalRulesHash ? (
                <div className="inline-flex flex-wrap items-center gap-2 rounded-lg border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] px-3 py-1.5 font-mono text-xs text-[var(--gp-ink)]">
                  <ShieldCheck
                    className="h-3.5 w-3.5 text-[var(--gp-accent)]"
                    aria-hidden="true"
                  />
                  <span>
                    Pravni okvir preverjen: 12. 12. 2026 · Odtis pravil:{" "}
                    <strong>{legalRulesHash}</strong>
                  </span>
                </div>
              ) : null}
              {slug === "legalizacija-gz-1c" ||
              slug === "preverjanje-pred-legalizacijo-gz-1c" ? (
                <p className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-3 text-xs leading-relaxed text-[var(--gp-ink-muted)]">
                  {GZ1C_LEGISLATIVE_STATUS_NOTICE_SL}
                </p>
              ) : null}
            </header>
            <div className="space-y-4 text-base leading-relaxed text-[var(--gp-ink-muted)]">
              {renderMdxBlocks(raw)}
            </div>
            {slug === "kompozitni-indeksi-in-odprti-podatki" ? (
              <section className="space-y-4 border-t border-[var(--gp-line)] pt-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-lg font-bold text-[var(--gp-ink)]">
                    Objavljene formule in uteži (enoten vir resnice)
                  </h2>
                  <span className="rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] px-2.5 py-0.5 font-mono text-xs text-[var(--gp-ink)]">
                    Odprti prostorski podatki
                  </span>
                </div>
                <div className="space-y-4">
                  {WAVE_B_PUBLISHED_FORMULAS.map((spec) => (
                    <div
                      key={spec.key}
                      className="space-y-2 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-4"
                    >
                      <h3 className="text-base font-bold text-[var(--gp-ink)]">
                        {spec.titleSl} (0–100)
                      </h3>
                      <p className="rounded-lg bg-[var(--gp-surface)] px-3 py-2 font-mono text-xs text-[var(--gp-ink)]">
                        {spec.formulaSl}
                      </p>
                      <ul className="space-y-1.5 text-xs text-[var(--gp-ink-muted)]">
                        {spec.components.map((c) => (
                          <li
                            key={c.key}
                            className="flex flex-wrap justify-between gap-2"
                          >
                            <span>
                              <strong className="text-[var(--gp-ink)]">
                                {c.labelSl}
                              </strong>{" "}
                              ({c.source}): {c.ruleSl}
                            </span>
                            <span className="font-mono font-semibold text-[var(--gp-ink)]">
                              maks. {c.maxPts} t.
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}
          </article>
        </div>
      </main>
      <MarcomFooter />
    </div>
  )
}
