import { Compass, Home, Map, Search } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"

import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"

export const metadata: Metadata = {
  title: "Stran ali parcela ni bila najdena | geopodatki.si",
  description:
    "Zahtevana stran ali parcela ne obstaja oziroma je bil naslov premaknjen. Odprite zemljevid, iskalnik parcel ali domačo stran.",
  robots: { index: false, follow: true },
}

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col overflow-x-hidden bg-[var(--gp-bg)] text-[var(--gp-ink)]">
      <MarcomHeader />
      <main
        className="relative mx-auto flex w-full flex-1 flex-col items-center justify-center px-4 py-16 text-center sm:px-6"
        style={{
          backgroundImage:
            "linear-gradient(to right, rgba(148, 163, 184, 0.16) 1px, transparent 1px), linear-gradient(to bottom, rgba(148, 163, 184, 0.16) 1px, transparent 1px)",
          backgroundSize: "40px 40px",
        }}
      >
        <div className="w-full max-w-2xl rounded-3xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-8 shadow-sm sm:p-10">
          <div className="mx-auto mb-5 inline-flex items-center gap-2 rounded-full border border-[var(--gp-accent)]/30 bg-[var(--gp-accent)]/10 px-3.5 py-1 font-mono text-xs font-semibold tracking-wide text-[var(--gp-accent)]">
            <Compass className="h-3.5 w-3.5" aria-hidden="true" />
            <span>404 · NI NAJDENO</span>
          </div>

          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Stran ali parcela ni bila najdena
          </h1>
          <p className="mx-auto mt-3 max-w-lg text-sm leading-relaxed text-[var(--gp-ink-muted)] sm:text-base">
            Naslov, ki ste ga odprli, ne obstaja, je nepopoln ali je bil
            premaknjen. Nadaljujte na zemljevidu ali poiščite parcelo prek
            iskalnika.
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/sl/zemljevid"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[var(--gp-accent-strong)] px-6 py-2.5 text-sm font-semibold text-[var(--gp-accent-contrast)] shadow-sm transition hover:bg-[var(--gp-accent)]"
            >
              <Map className="h-4 w-4" aria-hidden="true" />
              Odpri zemljevid
            </Link>
            <Link
              href="/sl/iskalnik"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface)] px-5 py-2.5 text-sm font-medium text-[var(--gp-ink)] transition hover:bg-[var(--gp-surface-muted)]"
            >
              <Search
                className="h-4 w-4 text-[var(--gp-accent)]"
                aria-hidden="true"
              />
              Iskalnik parcel
            </Link>
            <Link
              href="/sl"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface)] px-5 py-2.5 text-sm font-medium text-[var(--gp-ink)] transition hover:bg-[var(--gp-surface-muted)]"
            >
              <Home
                className="h-4 w-4 text-[var(--gp-accent)]"
                aria-hidden="true"
              />
              Nazaj na domačo stran
            </Link>
          </div>

          <p className="mt-7 text-xs text-[var(--gp-ink-muted)]">
            Potrebujete pomoč? Pišite nam na{" "}
            <a
              href="mailto:podpora@geopodatki.si"
              className="font-semibold text-[var(--gp-ink)] underline-offset-4 hover:text-[var(--gp-accent)] hover:underline"
            >
              podpora@geopodatki.si
            </a>
            .
          </p>
        </div>
      </main>
      <MarcomFooter />
    </div>
  )
}
