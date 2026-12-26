import { SLOVENIAN_MUNICIPALITIES_212 } from "@itservant/mod-cadastre"
import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import {
  ObcineDirectoryClient,
  type ObcineDirectoryItem,
} from "@/components/obcine/ObcineDirectoryClient"

export const revalidate = 3600

export const metadata: Metadata = {
  title:
    "Vseh 212 slovenskih občin — OPN, predkupna pravica in cene ETN | geopodatki.si",
  description:
    "Pregled prostorskih načrtov (OPN), občinske predkupne pravice in preverjenih tržnih cen nepremičnin (GURS ETN) za vseh 212 občin v Sloveniji.",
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

  const items: ObcineDirectoryItem[] = SLOVENIAN_MUNICIPALITIES_212.map(
    (m) => ({
      obcinaSifra: m.obcinaSifra,
      obcinaName: m.obcinaName,
      slug: m.slug,
      isMestna: m.isMestna,
      uradniListRef: m.uradniListRef,
      responseDays: m.responseDays,
    })
  )

  return (
    <div className="min-h-screen bg-[var(--gp-bg)] text-[var(--gp-ink)]">
      <MarcomHeader />
      <main className="mx-auto w-full max-w-[1440px] space-y-8 px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
        <header className="space-y-4">
          <p className="text-xs font-bold tracking-widest text-[var(--gp-accent)] uppercase">
            Imenik prostorskih in tržnih podatkov · Slovenija
          </p>
          <h1 className="text-3xl font-extrabold tracking-tight text-[var(--gp-ink)] sm:text-4xl">
            Slovenske občine ({String(SLOVENIAN_MUNICIPALITIES_212.length)})
          </h1>
          <p className="max-w-3xl text-base leading-relaxed text-[var(--gp-ink-muted)]">
            Na enem mestu preverite prostorske pogoje iz občinskih načrtov
            (OPN), veljavnost zakonite občinske predkupne pravice ter preverjene
            tržne cene nepremičnin iz uradne evidence GURS ETN za vsako občino v
            Sloveniji.
          </p>
        </header>

        <ObcineDirectoryClient municipalities={items} />
      </main>
      <MarcomFooter />
    </div>
  )
}
