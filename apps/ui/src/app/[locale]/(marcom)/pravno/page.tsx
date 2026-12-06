import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { Logo } from "@/components/brand/Logo"
import { ThemeToggle } from "@/components/theme/ThemeToggle"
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
    <div className="min-h-screen bg-[var(--gp-bg)] px-4 py-8 text-[var(--gp-ink)] sm:px-6 lg:px-8">
      <div className="mx-auto max-w-3xl space-y-7">
        <header className="gp-nav sticky top-4 z-30 mx-auto flex w-full max-w-6xl items-center justify-between rounded-full border border-[var(--gp-line)] bg-[var(--gp-nav-bg)] px-5 py-2.5 shadow-[var(--gp-nav-shadow)] backdrop-blur-md">
          <Link href="/" className="inline-flex items-center">
            <Logo wordmarkPx={27} />
          </Link>
          <ThemeToggle />
        </header>

        <div className="pt-4">
          <Link
            href="/"
            className="inline-block font-mono text-sm font-medium text-[var(--gp-accent)] hover:underline"
          >
            ← Nazaj na geopodatki.si
          </Link>
        </div>

        <h1 className="text-[clamp(2.35rem,4.8vw,3.65rem)] leading-[1.08] font-extrabold tracking-[-0.025em] text-[var(--gp-ink)]">
          Pravno obvestilo in viri podatkov
        </h1>

        <section className="space-y-3 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm">
          <h2 className="text-[clamp(1.65rem,3vw,2.25rem)] leading-tight font-bold text-[var(--gp-ink)]">
            Informativni značaj prikazov
          </h2>
          <p className="text-[1.125rem] leading-[1.6] text-[var(--gp-ink-muted)]">
            Vsi prikazi, ocene stanja in preverjanja pred legalizacijo po GZ-1C
            so izključno informativne narave in ne nadomeščajo uradne geodetske
            izmere, lokacijske informacije, pravnega mnenja ali upravne odločbe
            pristojnega organa.
          </p>
        </section>

        <section className="space-y-3 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm">
          <h2 className="text-[clamp(1.65rem,3vw,2.25rem)] leading-tight font-bold text-[var(--gp-ink)]">
            Navedba virov javnih podatkov (CC BY 4.0)
          </h2>
          <p className="text-[1.125rem] leading-[1.6] text-[var(--gp-ink-muted)]">
            Prostorski podatki temeljijo na javno dostopnih evidencah Geodetske
            uprave Republike Slovenije (GURS — Kataster nepremičnin, DOF025,
            RPE) in Ministrstva za naravne vire in prostor (MNVP — PIS), ki se
            uporabljajo pod pogoji licence Creative Commons Priznanje avtorstva
            4.0 (CC BY 4.0).
          </p>
        </section>

        <footer className="border-t border-[var(--gp-line)] pt-4 text-sm text-[var(--gp-ink-muted)]">
          Developed by ITServant | Engineered. Deployed. Served.
        </footer>
      </div>
    </div>
  )
}
