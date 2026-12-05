import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { Link } from "@/lib/navigation"

export const dynamic = "force-static"

export const metadata: Metadata = {
  title: "Pravno obvestilo in viri podatkov | geopodatki.si",
  description:
    "Pravno obvestilo, omejitev odgovornosti za GZ-1C informativno preverjanje ter navedba virov javnih prostorskih podatkov (CC BY 4.0).",
}

export default async function PravnoPage({
  params,
}: {
  params: Promise<{ locale: Locale }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  return (
    <div className="min-h-screen bg-[#060A12] px-4 py-12 text-slate-200 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <Link
          href="/"
          className="inline-block font-mono text-xs text-cyan-400 hover:underline"
        >
          ← Nazaj na geopodatki.si
        </Link>

        <h1 className="text-2xl font-bold text-white">
          Pravno obvestilo in viri podatkov
        </h1>

        <section className="space-y-2 rounded-xl border border-slate-800 bg-slate-950 p-5 text-sm leading-relaxed text-slate-300">
          <h2 className="font-semibold text-white">
            Informativni značaj prikazov
          </h2>
          <p>
            Vsi prikazi, ocene stanja in preverjanja pred legalizacijo po GZ-1C
            so izključno informativne narave in ne nadomeščajo uradnega
            geodetskega elaborata, lokacijske informacije, pravnega mnenja ali
            upravne odločbe pristojnega organa.
          </p>
        </section>

        <section className="space-y-2 rounded-xl border border-slate-800 bg-slate-950 p-5 text-sm leading-relaxed text-slate-300">
          <h2 className="font-semibold text-white">
            Navedba virov javnih podatkov (CC BY 4.0)
          </h2>
          <p>
            Prostorski podatki temeljijo na javno dostopnih evidencah Geodetske
            uprave Republike Slovenije (GURS — Kataster nepremičnin, DOF025,
            RPE) in Ministrstva za naravne vire in prostor (MNVP — PIS), ki se
            uporabljajo pod pogoji licence Creative Commons Priznanje avtorstva
            4.0 (CC BY 4.0).
          </p>
        </section>

        <footer className="pt-4 text-xs text-slate-500">
          Developed by ITServant | Engineered. Deployed. Served.
        </footer>
      </div>
    </div>
  )
}
