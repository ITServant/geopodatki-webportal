import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"

import { PredlogiFormClient } from "./_components/PredlogiFormClient"

export const metadata: Metadata = {
  title: "Predlogi in pripombe k podatkom | geopodatki.si",
  description:
    "Sporočite manjkajoči podatek, neskladje v prostorskih slojih ali predlog za novo funkcionalnost portala geopodatki.si.",
}

export default async function PredlogiPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: Locale }>
  searchParams: Promise<{ predmet?: string }>
}) {
  const [{ locale }, query] = await Promise.all([params, searchParams])
  setRequestLocale(locale)

  return (
    <div className="min-h-screen overflow-x-hidden bg-[var(--gp-bg)] text-[var(--gp-ink)]">
      <MarcomHeader />
      <main className="mx-auto w-full max-w-[1440px] space-y-8 px-4 py-8 pt-6 sm:px-6 lg:px-8">
        <div className="space-y-2 pt-2">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Predlogi in izboljšave podatkov
          </h1>
          <p className="max-w-2xl text-sm text-[var(--gp-ink-muted)]">
            Ste na parceli, stavbi ali stanovanju opazili neskladje v javnih
            evidencah ali pogrešate določen sloj? Pošljite nam predlog za
            nadaljnje posodobitve.
          </p>
        </div>

        <PredlogiFormClient initialPredmet={query.predmet ?? ""} />
      </main>
      <MarcomFooter />
    </div>
  )
}
