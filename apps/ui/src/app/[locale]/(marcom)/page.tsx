import { PRIMER_PRIKAZA_PARCELS } from "@itservant/mod-cadastre"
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
  title: "geopodatki — Kataster, namenska raba in GZ-1C na enem mestu",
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
    <div className="relative min-h-screen overflow-x-clip bg-[var(--gp-bg)] text-[var(--gp-ink)]">
      {/* Subtle geometric cadastral parcel grid backdrop */}
      <svg
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 h-full w-full"
        style={{ opacity: 0.045 }}
      >
        <defs>
          <pattern
            id="gp-cadastral-pattern"
            width="160"
            height="160"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 0 40 L 160 28 M 0 112 L 160 124 M 44 0 L 58 160 M 118 0 L 106 160"
              fill="none"
              stroke="var(--gp-line-control)"
              strokeWidth="1"
            />
            <path
              d="M 48 36 L 114 32 L 109 118 L 54 114 Z"
              fill="none"
              stroke="var(--gp-line-control)"
              strokeWidth="1.25"
              strokeDasharray="4 4"
            />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#gp-cadastral-pattern)" />
      </svg>

      <div className="relative mx-auto flex min-h-screen max-w-6xl flex-col px-4 py-6 sm:px-6 lg:px-8">
        {/* Floating scroll-condensing header pill */}
        <header className="gp-nav sticky top-4 z-30 mx-auto flex w-full max-w-6xl items-center justify-between rounded-full border border-[var(--gp-line)] bg-[var(--gp-nav-bg)] px-5 py-2.5 shadow-[var(--gp-nav-shadow)] backdrop-blur-md">
          <Link href="/" className="inline-flex items-center">
            <Logo wordmarkPx={27} />
          </Link>

          <div className="flex items-center gap-2.5">
            <a
              href="#cakalna-lista"
              className="inline-flex items-center rounded-full bg-[var(--gp-accent-strong)] px-4 py-1.5 text-xs font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)]"
            >
              Prednostni dostop
            </a>
            <ThemeToggle />
          </div>
        </header>

        {/* Main Hero + Interactive 5-Second Aha! Card */}
        <main className="my-auto grid grid-cols-1 items-start gap-10 py-10 lg:grid-cols-[1.12fr_0.88fr]">
          <div className="space-y-6">
            <h1 className="text-[clamp(2rem,3.2vw,2.75rem)] leading-[1.08] font-extrabold tracking-[-0.025em] text-balance text-[var(--gp-ink)]">
              Celoten kataster, namenska raba in preverjanje pred legalizacijo
              na enem mestu.
            </h1>

            <p className="text-[1.125rem] leading-[1.6] text-[var(--gp-ink-muted)]">
              Takojšen naslovni vpogled v urejenost meje, primerjava stavbnega
              obrisa na ortofotu DOF025, georeferencirani izvozi{" "}
              <code className="rounded border border-[var(--gp-line)] bg-[var(--gp-surface)] px-1.5 py-0.5 font-mono text-sm text-[var(--gp-accent)]">
                .dxf
              </code>{" "}
              (D96/TM – EPSG:3794), PDF poročila o nepremičnini in informativno
              preverjanje pogojev pred legalizacijo po GZ-1C.
            </p>

            <div id="cakalna-lista" className="pt-2">
              <h2 className="mb-4 text-[clamp(1.65rem,3vw,2.25rem)] leading-tight font-bold text-[var(--gp-ink)]">
                Pridružite se prednostni čakalni listi
              </h2>
              <WaitlistForm />
            </div>
          </div>

          <div>
            <ParcelPreviewCard parcels={PRIMER_PRIKAZA_PARCELS} />
          </div>
        </main>

        {/* Footer */}
        <footer className="mt-8 flex flex-col items-start justify-between gap-4 border-t border-[var(--gp-line)] pt-6 text-sm text-[var(--gp-ink-muted)] sm:flex-row sm:items-center">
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
