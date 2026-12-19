import { ArrowLeft, ArrowRight, FileText } from "lucide-react"
import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { loadMdxDocument } from "@/lib/mdx-content"
import { Link } from "@/lib/navigation"

export const dynamic = "force-static"

const pravnoDoc = loadMdxDocument("pravno")

export const metadata: Metadata = {
  title: "Pravno središče, pogoji uporabe in GDPR | geopodatki.si",
  description: pravnoDoc.frontmatter.description,
}

const LEGAL_DOCS = [
  {
    slug: "impressum",
    title: "Impressum in operater",
    description:
      "Podatki o operaterju ECO-VIVO d.o.o., status nezavezanca za DDV in odgovornost za prostorske prikaze.",
  },
  {
    slug: "pogoji",
    title: "Splošni pogoji uporabe",
    description:
      "Pogoji brezplačne in plačljive uporabe, beta promocijske kode ter plačila Stripe in SEPA nakazila na račun podjetja.",
  },
  {
    slug: "zasebnost",
    title: "Zasebnost (GDPR in ZVOP-2)",
    description:
      "Zakaj ne obdelujemo EMŠO in imen zasebnih lastnikov parcel ter katere podatke obdelujemo ob naročilu.",
  },
  {
    slug: "piskotki",
    title: "Piškotki in lokalna shramba",
    description:
      "Nujni piškotki, lokalna shramba brskalnika za Moje parcele in brezoglasna statistika Umami.",
  },
  {
    slug: "viri",
    title: "Javni registri in licence",
    description:
      "Seznam vseh registrov GURS, MNVP, MKGP, MK/ZVKD in ARSO pod licenco CC BY 4.0 ter vpogled v eZK.",
  },
] as const

export default async function PravnoPage({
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
        <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--gp-accent)] hover:underline"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Nazaj na zemljevid
          </Link>
          <span className="font-mono text-xs text-[var(--gp-ink-muted)]">
            Operater: ECO-VIVO d.o.o.
          </span>
        </div>

        <div className="max-w-3xl space-y-2">
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            Pravno središče in varstvo podatkov
          </h1>
          <p className="text-base text-[var(--gp-ink-muted)]">
            Pregled pravnih pogojev, varstva osebnih podatkov (GDPR in ZVOP-2),
            politike piškotkov ter virov javnih prostorskih evidenc pod licenco
            CC BY 4.0.
          </p>
        </div>

        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {LEGAL_DOCS.map((doc) => (
            <Link
              key={doc.slug}
              href={`/pravno/${doc.slug}`}
              className="flex flex-col justify-between rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm transition hover:border-[var(--gp-accent)]"
            >
              <div className="space-y-2">
                <div className="inline-flex items-center gap-2 font-mono text-xs font-semibold text-[var(--gp-accent)] uppercase">
                  <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                  Dokument
                </div>
                <h2 className="text-lg font-bold text-[var(--gp-ink)]">
                  {doc.title}
                </h2>
                <p className="text-sm leading-relaxed text-[var(--gp-ink-muted)]">
                  {doc.description}
                </p>
              </div>
              <span className="mt-5 inline-flex items-center gap-1 text-xs font-semibold text-[var(--gp-accent)]">
                Preberite dokument
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </Link>
          ))}
        </section>

        <section className="space-y-3 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-6">
          <h2 className="text-lg font-bold text-[var(--gp-ink)]">
            Povezani dokumenti in vodniki
          </h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <Link
              href="/vodnik/zakaj-ne-prikazujemo-lastnikov-ezk"
              className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-4 text-sm font-semibold hover:border-[var(--gp-accent)]"
            >
              Zakaj ne prikazujemo lastnikov parcel (eZK) →
            </Link>
            <Link
              href="/vodnik"
              className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-4 text-sm font-semibold hover:border-[var(--gp-accent)]"
            >
              Vsi vodniki po predpisih in katastru →
            </Link>
            <Link
              href="/cenik"
              className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-4 text-sm font-semibold hover:border-[var(--gp-accent)]"
            >
              Cenik za zasebnike in podjetja →
            </Link>
          </div>
        </section>
      </main>
      <MarcomFooter />
    </div>
  )
}
