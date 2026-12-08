import fs from "node:fs/promises"
import path from "node:path"

import { ArrowLeft } from "lucide-react"
import type { Metadata } from "next"
import { notFound } from "next/navigation"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { Link } from "@/lib/navigation"
import { renderMdxBlocks } from "@/lib/render-mdx-blocks"
import { safeJsonLd } from "@/lib/safe-json-ld"

const GUIDES_LIST = [
  {
    slug: "zakaj-ne-prikazujemo-lastnikov-ezk",
    title: "Zakaj ne prikazujemo lastnikov parcel in kako jih preverite v eZK",
    description:
      "Pojasnilo glede varstva osebnih podatkov (GDPR in ZVOP-2), povezovanja parcel prek STAVBE_PARCELE ter navodila za uradni vpogled v Elektronsko zemljiško knjigo (eZK).",
  },
  {
    slug: "kako-brati-povzetek",
    title: "Kako brati brezplačni povzetek parcele in PDF",
    description:
      "Razlaga uradne in geometrijske površine, odstopanja nad 1 %, faktorja zazidanosti (FZ), največjega včrtanega pravokotnika in namenske rabe.",
  },
  {
    slug: "legalizacija-gz-1c",
    title: "Legalizacija objektov po Gradbenem zakonu (GZ-1C)",
    description:
      "Pregled rokov, razredov dokazil in potrebnih mnenjedajalcev za preverjanje možnosti legalizacije obstoječih stavb po GZ-1C.",
  },
  {
    slug: "urejena-meja-in-odstopanje-povrsine",
    title: "Urejena meja in odstopanje površine parcele",
    description:
      "Zakaj se uradna površina v katastru razlikuje od geometrijske površine in kdaj je priporočljiva geodetska ureditev meje.",
  },
  {
    slug: "preverjanje-pred-legalizacijo-gz-1c",
    title: "Preverjanje nepremičnine pred legalizacijo po GZ-1C",
    description:
      "Kaj morate preveriti v katastru nepremičnin, prostorskih aktih OPN in mnenjih mnenjedajalcev pred začetkom postopka legalizacije.",
  },
  {
    slug: "poplavna-nevarnost-plazovitost-vvo-in-obcinski-opn",
    title:
      "Poplavna nevarnost, plazovitost (GeoZS), vodovarstvena območja in občinski OPN: kaj preveriti pred nakupom parcele",
    description:
      "Praktičen vodnik za razumevanje slojev DRSV (Q10/Q100/Q500, VVO, priobalna zemljišča ZV-1), terensko preverjenih plazov GeoZS ter določil občinskih prostorskih načrtov (OPN).",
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
          name: "ECO VIVO d.o.o.",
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
          <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
            <div className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-4">
              <p className="mb-3 font-mono text-xs font-semibold text-[var(--gp-ink-muted)] uppercase">
                Vodniki
              </p>
              <ul className="space-y-1.5 text-sm">
                {GUIDES_LIST.map((item) => {
                  const active = item.slug === slug

                  return (
                    <li key={item.slug}>
                      <Link
                        href={`/vodnik/${item.slug}`}
                        className={`block rounded-xl px-3 py-2 transition ${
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
                Pravni in GDPR dokumenti
              </p>
              <ul className="mt-2 space-y-1.5">
                <li>
                  <Link
                    href="/pravno/zasebnost"
                    className="font-semibold text-[var(--gp-accent)] hover:underline"
                  >
                    Zasebnost (GDPR in ZVOP-2) →
                  </Link>
                </li>
                <li>
                  <Link
                    href="/pravno/viri"
                    className="font-semibold text-[var(--gp-accent)] hover:underline"
                  >
                    Javni registri in licence →
                  </Link>
                </li>
              </ul>
            </div>
          </aside>

          <article className="space-y-5 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 sm:p-8">
            <header className="space-y-2 border-b border-[var(--gp-line)] pb-5">
              <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
                {guide.title}
              </h1>
              <p className="text-base text-[var(--gp-ink-muted)]">
                {guide.description}
              </p>
            </header>
            <div className="space-y-4 text-base leading-relaxed text-[var(--gp-ink-muted)]">
              {renderMdxBlocks(raw)}
            </div>
          </article>
        </div>
      </main>
      <MarcomFooter />
    </div>
  )
}
