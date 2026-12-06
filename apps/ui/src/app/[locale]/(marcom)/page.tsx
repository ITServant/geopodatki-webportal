import { PRIMER_PRIKAZA_PARCELS } from "@itservant/mod-cadastre"
import { Info } from "lucide-react"
import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { Logo } from "@/components/brand/Logo"
import { ThemeToggle } from "@/components/theme/ThemeToggle"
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
    <div className="min-h-screen bg-[var(--gp-bg)] text-[var(--gp-ink)]">
      {/* Subtle coordinate grid backdrop */}
      <div
        className="pointer-events-none fixed inset-0 opacity-50"
        style={{
          backgroundImage:
            "linear-gradient(to right, var(--gp-map-grid) 1px, transparent 1px), linear-gradient(to bottom, var(--gp-map-grid) 1px, transparent 1px)",
          backgroundSize: "48px 48px",
        }}
      />

      <div className="relative mx-auto flex min-h-screen max-w-6xl flex-col px-4 py-6 sm:px-6 lg:px-8">
        {/* Floating scroll-condensing header pill */}
        <header className="gp-nav sticky top-4 z-30 flex items-center justify-between rounded-full px-5 py-3">
          <Link href="/" className="inline-flex items-center">
            <Logo markSize={24} />
          </Link>

          <div className="flex items-center gap-2.5">
            <span className="hidden items-center gap-1.5 rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface)] px-3 py-1 text-xs font-medium text-[var(--gp-ink-muted)] sm:inline-flex">
              <Info
                className="h-3.5 w-3.5 text-[var(--gp-accent)]"
                aria-hidden="true"
              />
              Informativni prikaz · Kmalu na voljo
            </span>
            <ThemeToggle />
          </div>
        </header>

        {/* Main Hero + Interactive 5-Second Aha! Card */}
        <main className="my-auto grid grid-cols-1 items-start gap-10 py-12 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-6">
            <div className="gp-num inline-flex items-center gap-2 rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface)] px-3 py-1 font-mono text-xs text-[var(--gp-ink-muted)]">
              D96/TM · EPSG:3794 · GURS KN in MNVP OPN
            </div>

            <h1 className="text-3xl font-bold tracking-tight text-[var(--gp-ink)] sm:text-4xl lg:text-5xl">
              Celoten kataster, namenska raba in preverjanje pred legalizacijo
              na enem mestu.
            </h1>

            <p className="text-base leading-relaxed text-[var(--gp-ink-muted)]">
              Takojšen naslovni vpogled v urejenost meje, primerjava stavbnega
              obrisa na ortofotu DOF025, georeferencirani izvozi{" "}
              <code className="rounded border border-[var(--gp-line)] bg-[var(--gp-surface)] px-1.5 py-0.5 font-mono text-xs text-[var(--gp-accent)]">
                .dxf
              </code>{" "}
              (D96/TM – EPSG:3794), PDF poročila o nepremičnini in informativno
              preverjanje pogojev pred legalizacijo po GZ-1C.
            </p>

            <div id="cakalna-lista" className="pt-2">
              <h2 className="mb-3 text-sm font-semibold text-[var(--gp-ink)]">
                Pridružite se prednostni čakalni listi
              </h2>
              <WaitlistForm />
            </div>
          </div>

          <div className="lg:col-span-6">
            <ParcelPreviewCard parcels={PRIMER_PRIKAZA_PARCELS} />
          </div>
        </main>

        {/* Footer */}
        <footer className="mt-8 flex flex-col items-start justify-between gap-4 border-t border-[var(--gp-line)] pt-6 text-xs text-[var(--gp-ink-muted)] sm:flex-row sm:items-center">
          <div className="space-y-1">
            <p className="font-medium text-[var(--gp-ink)]">
              Developed by ITServant | Engineered. Deployed. Served.
            </p>
            <p>
              Vir prostorskih podatkov: GURS (Kataster nepremičnin, DOF025) in
              MNVP (PIS) · Licenca CC BY 4.0.
            </p>
          </div>
          <Link
            href="/pravno"
            className="font-medium text-[var(--gp-accent)] underline-offset-4 hover:underline"
          >
            Pravno obvestilo in viri podatkov
          </Link>
        </footer>
      </div>
    </div>
  )
}
