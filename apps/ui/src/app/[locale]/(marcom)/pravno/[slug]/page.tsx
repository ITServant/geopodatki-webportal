import fs from "node:fs/promises"
import path from "node:path"

import { ArrowLeft } from "lucide-react"
import type { Metadata } from "next"
import { notFound } from "next/navigation"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { CookieSettingsButton } from "@/components/elementary/CookieConsent"
import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { Link } from "@/lib/navigation"
import { renderMdxBlocks } from "@/lib/render-mdx-blocks"
import { safeJsonLd } from "@/lib/safe-json-ld"

const LEGAL_DOCS = [
  {
    slug: "impressum",
    title: "Impressum in podatki o operaterju",
    description:
      "Podatki o operaterju platforme geopodatki.si (ECO-VIVO d.o.o.), matična in davčna številka, status nezavezanca za DDV ter odgovornost za prostorske prikaze.",
  },
  {
    slug: "pogoji",
    title: "Splošni pogoji uporabe platforme",
    description:
      "Splošni pogoji uporabe portala geopodatki.si, naročanja plačljivih poročil in CAD/GIS datotek, ZVPot-1 in ZIsRPS obvestila ter plačilnih metod Stripe in SEPA.",
  },
  {
    slug: "zasebnost",
    title: "Varstvo osebnih podatkov (GDPR in ZVOP-2)",
    description:
      "Politika zasebnosti platforme geopodatki.si v skladu z uredbo GDPR in zakonom ZVOP-2, pojasnilo glede ne-obdelave EMŠO in lastnikov parcel ter pravice posameznikov.",
  },
  {
    slug: "piskotki",
    title: "Politika piškotkov in lokalne shrambe",
    description:
      "Pregled nujnih piškotkov, lokalne shrambe brskalnika za orodje Moje parcele ter anonimizirane analitike Umami na geopodatki.si.",
  },
  {
    slug: "viri",
    title: "Javni registri, viri podatkov in licence",
    description:
      "Celoten seznam javnih prostorskih registrov (GURS KN, RPE, MNVP PIS, ZKGJI, MKGP GERK, DRSV, GeoZS, MK/ZVKD eVRD, ARSO) pod licenco CC BY 4.0.",
  },
] as const

const DOC_MAP = new Map(LEGAL_DOCS.map((d) => [d.slug, d]))

export function generateStaticParams() {
  return LEGAL_DOCS.map((doc) => ({ slug: doc.slug }))
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const { slug } = await params
  const doc = DOC_MAP.get(slug as (typeof LEGAL_DOCS)[number]["slug"])
  if (!doc) {
    return { title: "Pravno | geopodatki.si" }
  }

  return {
    title: `${doc.title} | geopodatki.si`,
    description: doc.description,
  }
}

export default async function PravnoDocPage({
  params,
}: {
  params: Promise<{ locale: Locale; slug: string }>
}) {
  const { locale, slug } = await params
  setRequestLocale(locale)

  const doc = DOC_MAP.get(slug as (typeof LEGAL_DOCS)[number]["slug"])
  if (!doc) {
    notFound()
  }

  const mdxPath = path.join(process.cwd(), "content", "pravno", `${slug}.mdx`)
  let raw = ""
  try {
    raw = await fs.readFile(mdxPath, "utf8")
  } catch {
    notFound()
  }

  const siblingDocs = LEGAL_DOCS.filter((item) => item.slug !== slug)

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        headline: doc.title,
        description: doc.description,
        inLanguage: "sl",
        publisher: {
          "@type": "Organization",
          name: "ECO-VIVO d.o.o.",
          url: "https://geopodatki.si",
        },
        mainEntityOfPage: `https://geopodatki.si/pravno/${slug}`,
      },
      {
        "@type": "FAQPage",
        mainEntity: [
          {
            "@type": "Question",
            name: doc.title,
            acceptedAnswer: {
              "@type": "Answer",
              text: doc.description,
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
            name: "Pravno",
            item: "https://geopodatki.si/pravno",
          },
          {
            "@type": "ListItem",
            position: 3,
            name: doc.title,
            item: `https://geopodatki.si/pravno/${slug}`,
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
        {/* Top Breadcrumb + Back Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <nav
            aria-label="Drobtinice"
            className="flex items-center gap-2 text-xs text-[var(--gp-ink-muted)]"
          >
            <Link href="/" className="hover:text-[var(--gp-accent)]">
              Domov
            </Link>
            <span>/</span>
            <Link href="/pravno" className="hover:text-[var(--gp-accent)]">
              Pravno
            </Link>
            <span>/</span>
            <span className="font-semibold text-[var(--gp-ink)]">
              {doc.title}
            </span>
          </nav>

          <div className="flex flex-wrap items-center gap-4 text-sm font-medium">
            <Link
              href="/pravno"
              className="inline-flex items-center gap-1.5 text-[var(--gp-accent)] hover:underline"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Nazaj na pravne dokumente
            </Link>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-[var(--gp-ink-muted)] hover:text-[var(--gp-accent)]"
            >
              ← Nazaj na zemljevid
            </Link>
          </div>
        </div>

        {/* Full-Width Two-Column Document Layout */}
        <div className="grid gap-8 lg:grid-cols-[280px_1fr]">
          <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
            <div className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-4">
              <p className="mb-3 font-mono text-xs font-semibold text-[var(--gp-ink-muted)] uppercase">
                Pravni in GDPR dokumenti
              </p>
              <ul className="list-none space-y-1.5 pl-0 text-sm">
                {LEGAL_DOCS.map((item) => {
                  const active = item.slug === slug

                  return (
                    <li key={item.slug}>
                      <Link
                        href={`/pravno/${item.slug}`}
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
                Vpogled lastništva
              </p>
              <p className="mt-1 text-[var(--gp-ink-muted)]">
                Zakaj ne prikazujemo lastnikov parcel in kako jih preverite v
                eZK.
              </p>
              <Link
                href="/vodnik/zakaj-ne-prikazujemo-lastnikov-ezk"
                className="mt-2 inline-block font-semibold text-[var(--gp-accent)] hover:underline"
              >
                Preberite vodnik →
              </Link>
            </div>
          </aside>

          <article className="space-y-5 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 sm:p-8">
            <header className="space-y-2 border-b border-[var(--gp-line)] pb-5">
              <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
                {doc.title}
              </h1>
              <p className="text-base text-[var(--gp-ink-muted)]">
                {doc.description}
              </p>
            </header>
            <div className="space-y-4 text-base leading-relaxed text-[var(--gp-ink-muted)]">
              {renderMdxBlocks(raw)}
            </div>
            {slug === "piskotki" ? (
              <div className="border-t border-[var(--gp-line)] pt-5">
                <CookieSettingsButton />
              </div>
            ) : null}
          </article>
        </div>

        {/* Related Docs & Guides */}
        <section className="space-y-3 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-6">
          <h2 className="text-lg font-bold text-[var(--gp-ink)]">
            Povezani dokumenti in vodniki
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {siblingDocs.slice(0, 3).map((item) => (
              <Link
                key={item.slug}
                href={`/pravno/${item.slug}`}
                className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-4 text-sm font-semibold hover:border-[var(--gp-accent)]"
              >
                {item.title} →
              </Link>
            ))}
            <Link
              href="/vodnik/zakaj-ne-prikazujemo-lastnikov-ezk"
              className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-4 text-sm font-semibold hover:border-[var(--gp-accent)]"
            >
              Vodnik: Lastništvo in eZK →
            </Link>
          </div>
        </section>
      </main>
      <MarcomFooter />
    </div>
  )
}
