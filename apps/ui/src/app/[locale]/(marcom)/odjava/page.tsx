import { AlertTriangle, CheckCircle2 } from "lucide-react"
import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import {
  suppressUnsubscribedEmail,
  verifyUnsubscribeToken,
} from "@/lib/email-unsubscribe"
import { getEnvVar } from "@/lib/env-vars"
import { Link } from "@/lib/navigation"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Odjava od obvestila GZ-1C | geopodatki.si",
  description: "Odjava od enkratnega obvestila ob uveljavitvi uredbe GZ-1C.",
  robots: {
    index: false,
    follow: false,
  },
}

interface PageProps {
  params: Promise<{ locale: Locale }>
  searchParams: Promise<{ token?: string }>
}

export default async function UnsubscribePage({
  params,
  searchParams,
}: PageProps) {
  const { locale } = await params
  setRequestLocale(locale)

  const resolvedSearch = await searchParams
  const token =
    typeof resolvedSearch.token === "string"
      ? resolvedSearch.token.trim()
      : null

  const payload = verifyUnsubscribeToken(token)
  let unsubscribed = false

  if (payload) {
    const dbUrl = getEnvVar("DATABASE_URL_APP")
    if (dbUrl) {
      unsubscribed = await suppressUnsubscribedEmail(dbUrl, payload.email)
    }
  }

  return (
    <div className="min-h-screen bg-[var(--gp-bg)] text-[var(--gp-ink)]">
      <MarcomHeader />

      <main className="mx-auto flex w-full max-w-2xl flex-col items-center px-4 py-16 sm:px-6 sm:py-24">
        <section className="w-full rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-xs sm:p-8">
          {unsubscribed && payload ? (
            <div className="space-y-4">
              <div className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[var(--gp-status-ok)]/12 text-[var(--gp-status-ok)]">
                <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-[var(--gp-ink)]">
                Uspešno ste se odjavili od obvestila GZ-1C
              </h1>
              <p className="text-sm leading-relaxed text-[var(--gp-ink-muted)]">
                Odjava je uspela. Vaš e-poštni naslov je odstranjen s seznama za
                enkratno obvestilo GZ-1C.
              </p>
              <p className="text-xs leading-relaxed text-[var(--gp-ink-muted)]">
                Upravljavec podatkov: ECO-VIVO d.o.o., Krakovska ulica 35, 1000
                Ljubljana (geopodatki.si). Podrobnosti o varstvu osebnih
                podatkov najdete v{" "}
                <Link
                  href="/zasebnost"
                  className="font-semibold text-[var(--gp-accent)] hover:underline"
                >
                  politiki zasebnosti
                </Link>
                .
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[var(--gp-status-warn)]/12 text-[var(--gp-status-warn)]">
                <AlertTriangle className="h-6 w-6" aria-hidden="true" />
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-[var(--gp-ink)]">
                Povezava za odjavo ni veljavna
              </h1>
              <p className="text-sm leading-relaxed text-[var(--gp-ink-muted)]">
                Povezava za odjavo je neveljavna, spremenjena ali je potekla. Če
                želite svoj e-poštni naslov odstraniti s seznama za obvestilo
                GZ-1C, nam pišite na{" "}
                <a
                  href="mailto:podpora@geopodatki.si"
                  className="font-semibold text-[var(--gp-accent)] hover:underline"
                >
                  podpora@geopodatki.si
                </a>
                .
              </p>
            </div>
          )}

          <div className="mt-6 flex flex-wrap gap-3 border-t border-[var(--gp-line)] pt-5">
            <Link
              href="/legalizacija"
              className="inline-flex items-center rounded-full bg-[var(--gp-accent)] px-5 py-2 text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent-strong)]"
            >
              Nazaj na /legalizacija
            </Link>
            <Link
              href="/"
              className="inline-flex items-center rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-5 py-2 text-sm font-semibold text-[var(--gp-ink)] transition hover:bg-[var(--gp-bg)]"
            >
              Odpri zemljevid
            </Link>
          </div>
        </section>
      </main>

      <MarcomFooter />
    </div>
  )
}
