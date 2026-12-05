import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { Link } from "@/lib/navigation"

import { ParcelPreviewCard } from "./_components/ParcelPreviewCard"
import { WaitlistForm } from "./_components/WaitlistForm"

export const dynamic = "force-static"

export const metadata: Metadata = {
  title: "geopodatki.si — Kataster, namenska raba in GZ-1C na enem mestu",
  description:
    "Takojšen naslovni in parcelni vpogled, georeferencirani DXF izvozi (D96/TM – EPSG:3794), PDF poročila o nepremičnini ter informativno preverjanje pred legalizacijo po GZ-1C.",
}

export default async function TeaserHomePage({
  params,
}: {
  params: Promise<{ locale: Locale }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  return (
    <div className="min-h-screen bg-[#060A12] text-slate-100">
      {/* Subtle coordinate grid backdrop */}
      <div className="pointer-events-none fixed inset-0 bg-[linear-gradient(to_right,#0f172a_1px,transparent_1px),linear-gradient(to_bottom,#0f172a_1px,transparent_1px)] [background-size:48px_48px] opacity-35" />

      <div className="relative mx-auto flex min-h-screen max-w-6xl flex-col px-4 py-8 sm:px-6 lg:px-8">
        {/* Top bar */}
        <header className="flex items-center justify-between border-b border-slate-800/80 pb-5">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-cyan-500/15 font-mono text-xs font-bold text-cyan-300 ring-1 ring-cyan-500/30">
              GP
            </span>
            <span className="font-mono text-sm font-semibold tracking-tight text-white">
              geopodatki.si
            </span>
          </div>

          <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-300">
            Informativni prikaz · Kmalu na voljo
          </span>
        </header>

        {/* Main Hero + Interactive 5-Second Aha! Card */}
        <main className="my-auto grid grid-cols-1 items-start gap-10 py-12 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-slate-800 bg-slate-900/80 px-3 py-1 font-mono text-xs text-cyan-300">
              D96/TM · EPSG:3794 · GURS KN in MNVP OPN
            </div>

            <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl lg:text-5xl">
              Celoten kataster, namenska raba in preverjanje pred legalizacijo
              na enem mestu.
            </h1>

            <p className="text-base leading-relaxed text-slate-300">
              Takojšen naslovni vpogled v urejenost meje, primerjava stavbnega
              obrisa na ortofotu DOF025, georeferencirani izvozi{" "}
              <code className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-xs text-cyan-300">
                .dxf
              </code>{" "}
              (D96/TM – EPSG:3794), PDF poročila o nepremičnini in informativno
              preverjanje pogojev pred legalizacijo po GZ-1C.
            </p>

            <div id="cakalna-lista" className="pt-2">
              <h2 className="mb-3 text-sm font-semibold text-slate-200">
                Pridružite se prednostni čakalni listi
              </h2>
              <WaitlistForm />
            </div>
          </div>

          <div className="lg:col-span-6">
            <ParcelPreviewCard />
          </div>
        </main>

        {/* Footer */}
        <footer className="mt-8 flex flex-col items-start justify-between gap-4 border-t border-slate-800/80 pt-6 text-xs text-slate-400 sm:flex-row sm:items-center">
          <div className="space-y-1">
            <p className="font-medium text-slate-300">
              Developed by ITServant | Engineered. Deployed. Served.
            </p>
            <p>
              Vir prostorskih podatkov: GURS (Kataster nepremičnin, DOF025) in
              MNVP (PIS) · Licenca CC BY 4.0.
            </p>
          </div>
          <Link
            href="/pravno"
            className="text-cyan-400 underline-offset-4 hover:underline"
          >
            Pravno obvestilo in viri podatkov
          </Link>
        </footer>
      </div>
    </div>
  )
}
