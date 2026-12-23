import { SLOVENIAN_MUNICIPALITIES_212 } from "@itservant/mod-cadastre"
import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { Link } from "@/lib/navigation"

export const revalidate = 3600

export const metadata: Metadata = {
  title:
    "Vseh 212 slovenskih občin — OPN, predkupna pravica in cene ETN | geopodatki.si",
  description:
    "Neodvisni agregator nespremenjenih javnih prostorskih registrov (GURS, eProstor/OPN, DRSV, ARSO, MKGP, ZGS, ZKGJI) za vseh 212 občin v Sloveniji.",
  alternates: {
    canonical: "https://geopodatki.si/obcine",
  },
}

export default async function ObcineIndexPage({
  params,
}: {
  params: Promise<{ locale: Locale }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  const mestne = SLOVENIAN_MUNICIPALITIES_212.filter((m) => m.isMestna)
  const ostale = SLOVENIAN_MUNICIPALITIES_212.filter((m) => !m.isMestna)

  return (
    <div className="min-h-screen bg-[var(--gp-bg)] text-[var(--gp-ink)]">
      <MarcomHeader />
      <main className="mx-auto w-full max-w-[1440px] space-y-8 px-4 py-8 sm:px-6 lg:px-8">
        <div className="space-y-2">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Slovenske občine ({String(SLOVENIAN_MUNICIPALITIES_212.length)})
          </h1>
          <p className="max-w-2xl text-sm text-[var(--gp-ink-muted)]">
            Preglejte občinske odloke o zakoniti predkupni pravici (ZUreP-3),
            enote urejanja prostora (OPN/EUP) in tržne mediane za vsako
            slovensko občino.
          </p>
        </div>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">
            12 mestnih občin (globinski OPN in odloki)
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {mestne.map((m) => (
              <Link
                key={m.obcinaSifra}
                href={`/obcine/${m.slug}`}
                className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-4 transition hover:border-[var(--gp-accent)]"
              >
                <p className="font-semibold">Mestna občina {m.obcinaName}</p>
                <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
                  {m.uradniListRef ?? "Odlok ZUreP-3"} · rok{" "}
                  {String(m.responseDays)} dni
                </p>
              </Link>
            ))}
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">
            Ostale občine ({String(ostale.length)})
          </h2>
          <div className="grid gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {ostale.map((m) => (
              <Link
                key={m.obcinaSifra}
                href={`/obcine/${m.slug}`}
                className="rounded-lg border border-[var(--gp-line)] bg-[var(--gp-surface)] px-3 py-2 text-xs font-medium transition hover:border-[var(--gp-accent)]"
              >
                {m.obcinaName}
              </Link>
            ))}
          </div>
        </section>
      </main>
      <MarcomFooter />
    </div>
  )
}
