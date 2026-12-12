import type { Metadata } from "next"

import { MarcomBreadcrumbs } from "@/components/elementary/MarcomBreadcrumbs"
import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"

import { PartnerjiClient } from "./_components/PartnerjiClient"

export const metadata: Metadata = {
  title: "Imenik strokovnih partnerjev | geopodatki.si",
  description:
    "Povezava s pooblaščenimi geodeti, arhitekti, projektanti, geomehaniki in nepremičninskimi pravniki za ureditev meje, projektiranje ter legalizacijo objektov.",
}

export default function PartnerjiPage() {
  return (
    <div className="min-h-screen bg-[var(--gp-bg)] text-[var(--gp-ink)]">
      <MarcomHeader />
      <div className="mx-auto w-full max-w-[1440px] space-y-8 px-4 py-8 sm:px-6 lg:px-8">
        <MarcomBreadcrumbs
          items={[
            { label: "Zemljevid", href: "/" },
            { label: "Imenik strokovnih partnerjev" },
          ]}
        />

        <div className="space-y-2 pt-1">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Imenik strokovnih partnerjev
          </h1>
          <p className="max-w-2xl text-sm text-[var(--gp-ink-muted)]">
            Po opravljenem prostorskem pregledu lahko oddate povpraševanje
            ustreznemu strokovnjaku. Posredujemo samo podatke parcele in vaš
            kontaktni vnos brez osebnih podatkov iz evidenc GURS.
          </p>
        </div>

        <PartnerjiClient />
      </div>
      <MarcomFooter />
    </div>
  )
}
