import type { Metadata } from "next"

import { Logo } from "@/components/brand/Logo"
import { ThemeToggle } from "@/components/theme/ThemeToggle"
import { Link } from "@/lib/navigation"

export const metadata: Metadata = {
  title: "Imenik strokovnih partnerjev | geopodatki.si",
  description:
    "Povezava z pooblaščenimi geodeti, arhitekti, projektanti in pravniki za ureditev meje ter legalizacijo objektov.",
}

const PARTNER_CATEGORIES = [
  {
    providerType: "geodet",
    title: "Pooblaščeni geodeti",
    leadHook: "geodet_precheck",
    description:
      "Ureditev meje, parcelacija, geodetski načrt ter evidentiranje stavbe in delov stavbe v kataster nepremičnin.",
    legalBasis: "ZKN, GZ-1C 146.a člen",
  },
  {
    providerType: "arhitekt",
    title: "Pooblaščeni arhitekti",
    leadHook: "arhitekt_design",
    description:
      "Ocena prostorske skladnosti z občinskim prostorskim načrtom (OPN), idejna zasnova in projektna dokumentacija.",
    legalBasis: "GZ-1, ZUreP-3",
  },
  {
    providerType: "projektant",
    title: "Odgovorni projektanti",
    leadHook: "projektant_review",
    description:
      "Priprava dokumentacije za legalizacijo, pridobivanje mnenj mnenjedajalcev ter izračun komunalnega prispevka.",
    legalBasis: "GZ-1",
  },
  {
    providerType: "odvetnik",
    title: "Nepremičninski odvetniki",
    leadHook: "odvetnik_legal",
    description:
      "Pravna preveritev zemljiškoknjižnega stanja, služnosti, solastniških deležev in upravnih postopkov.",
    legalBasis: "SPZ, ZZK-1",
  },
] as const

export default function PartnerjiPage() {
  return (
    <div className="min-h-screen bg-[var(--gp-bg)] px-4 py-8 text-[var(--gp-ink)] sm:px-6 lg:px-8">
      <div className="mx-auto max-w-5xl space-y-8">
        <header className="flex items-center justify-between border-b border-[var(--gp-line)] pb-4">
          <Logo />
          <div className="flex items-center gap-4 text-sm">
            <Link
              href="/zemljevid"
              className="text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
            >
              Zemljevid
            </Link>
            <Link
              href="/cenik/podjetja"
              className="text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
            >
              Za podjetja
            </Link>
            <ThemeToggle />
          </div>
        </header>

        <div className="space-y-2">
          <h1 className="text-3xl font-semibold tracking-tight">
            Imenik strokovnih partnerjev
          </h1>
          <p className="max-w-2xl text-sm text-[var(--gp-ink-muted)]">
            Po opravljenem prostorskem pregledu lahko oddate povpraševanje
            ustreznemu strokovnjaku. Posredujemo samo podatke parcele in vaš
            kontaktni vnos brez osebnih podatkov iz evidenc GURS.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {PARTNER_CATEGORIES.map((item) => (
            <section
              key={item.providerType}
              className="flex flex-col justify-between rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-lg font-semibold">{item.title}</h2>
                  <span className="rounded bg-[var(--gp-bg)] px-2 py-0.5 font-mono text-xs text-[var(--gp-ink-muted)]">
                    {item.legalBasis}
                  </span>
                </div>
                <p className="text-sm text-[var(--gp-ink-muted)]">
                  {item.description}
                </p>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-[var(--gp-line)] pt-3">
                <span className="font-mono text-xs text-[var(--gp-ink-muted)]">
                  hook: {item.leadHook}
                </span>
                <Link
                  href={`/iskalnik?leadHook=${item.leadHook}`}
                  className="rounded-lg bg-[var(--gp-accent)] px-3 py-1.5 text-xs font-medium text-white"
                >
                  Izberite parcelo
                </Link>
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}
