import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { Link } from "@/lib/navigation"

import { KontaktFormClient } from "./_components/KontaktFormClient"

export const metadata: Metadata = {
  title: "Kontakt, podpora in poslovna povpraševanja | geopodatki.si",
  description:
    "Stopite v stik z ekipo geopodatki.si (ECO-VIVO d.o.o.) za vprašanja glede poročil o nepremičninah, poslovnih paketov, katastrskih podatkov ali varstva osebnih podatkov.",
}

export default async function KontaktPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: Locale }>
  searchParams: Promise<{ kategorija?: string; ko?: string; st?: string }>
}) {
  const [{ locale }, query] = await Promise.all([params, searchParams])
  setRequestLocale(locale)

  return (
    <div className="min-h-screen overflow-x-hidden bg-[var(--gp-bg)] text-[var(--gp-ink)]">
      <MarcomHeader />
      <main className="mx-auto w-full max-w-[1440px] space-y-8 px-4 py-8 pt-6 sm:px-6 lg:px-8">
        <div className="space-y-2 pt-2">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Kontakt in podpora
          </h1>
          <p className="max-w-2xl text-sm text-[var(--gp-ink-muted)]">
            Pošljite nam vprašanje glede naročil, poslovnih paketov, katastrskih
            slojev ali varstva osebnih podatkov. Naša ekipa vam bo odgovorila v
            najkrajšem možnem času.
          </p>
          <p className="text-xs text-[var(--gp-ink-muted)]">
            Imate predlog za nov sloj ali ste opazili neskladje v podatkih?{" "}
            <Link
              href="/predlogi"
              className="font-semibold text-[var(--gp-accent)] underline-offset-4 hover:underline"
            >
              Oddajte predlog v razdelku Predlogi in pripombe →
            </Link>
          </p>
          <p className="text-xs text-[var(--gp-ink-muted)]">
            Potrebujete več uporabniških sedežev, API kvote ali letno licenco za
            podjetje oziroma občino?{" "}
            <Link
              href="/ponudba-po-meri"
              className="font-semibold text-[var(--gp-accent)] underline-offset-4 hover:underline"
            >
              Spoznajte ponudbo po meri →
            </Link>
          </p>
        </div>

        <KontaktFormClient
          initialCategory={query.kategorija}
          initialKo={query.ko}
          initialParcel={query.st}
        />
      </main>
      <MarcomFooter />
    </div>
  )
}
