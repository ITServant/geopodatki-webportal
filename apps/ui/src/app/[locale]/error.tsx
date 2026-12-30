"use client"

// Error boundaries must be Client Components - https://nextjs.org/docs/app/api-reference/file-conventions/error#error
import * as Sentry from "@sentry/nextjs"
import { AlertTriangle, Home, RefreshCw } from "lucide-react"
import Link from "next/link"
import { useEffect } from "react"

import { isDevelopment } from "@/lib/general-helpers"

interface Props {
  readonly error: Error & { readonly digest?: string }
  readonly reset: () => void
}

export default function ErrorPage({ error, reset }: Props) {
  useEffect(() => {
    Sentry.captureException(error)
  }, [error])

  const isDev = isDevelopment()

  return (
    <section
      className="relative flex min-h-[calc(100dvh-10rem)] w-full items-center justify-center overflow-hidden bg-[var(--gp-bg)] px-4 py-16 text-[var(--gp-ink)] sm:px-6"
      style={{
        backgroundImage:
          "linear-gradient(to right, rgba(148, 163, 184, 0.16) 1px, transparent 1px), linear-gradient(to bottom, rgba(148, 163, 184, 0.16) 1px, transparent 1px)",
        backgroundSize: "40px 40px",
      }}
    >
      <div className="relative w-full max-w-xl rounded-3xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-8 text-center shadow-sm sm:p-10">
        <div className="mx-auto mb-5 inline-flex items-center gap-2 rounded-full border border-red-500/30 bg-red-500/10 px-3.5 py-1 font-mono text-xs font-semibold tracking-wide text-red-700 dark:text-red-300">
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
          <span>NAPAKA</span>
        </div>

        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
          Pri nalaganju strani je prišlo do napake
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[var(--gp-ink-muted)] sm:text-base">
          Prišlo je do nepričakovane tehnične težave pri prikazu te vsebine.
          Poskusite znova ali se vrnite na domačo stran.
        </p>

        {error.digest ? (
          <div className="mx-auto mt-5 inline-block rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] px-3.5 py-2 font-mono text-xs text-[var(--gp-ink-muted)]">
            Referenca napake: {error.digest}
          </div>
        ) : null}

        {isDev && (
          <div className="mt-5 w-full overflow-x-auto rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-3 text-left font-mono text-xs text-[var(--gp-ink)]">
            <p className="mb-1 font-semibold">{error.message}</p>
            <pre className="whitespace-pre-wrap text-[var(--gp-ink-muted)]">
              {error.stack?.split("\n").slice(0, 7).join("\n")}
            </pre>
          </div>
        )}

        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => {
              reset()
            }}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[var(--gp-accent-strong)] px-6 py-2.5 text-sm font-semibold text-[var(--gp-accent-contrast)] shadow-sm transition hover:bg-[var(--gp-accent)]"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Poskusi znova
          </button>
          <Link
            href="/sl"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface)] px-5 py-2.5 text-sm font-medium text-[var(--gp-ink)] transition hover:bg-[var(--gp-surface-muted)]"
          >
            <Home
              className="h-4 w-4 text-[var(--gp-accent)]"
              aria-hidden="true"
            />
            Domača stran
          </Link>
        </div>

        <p className="mt-6 text-xs text-[var(--gp-ink-muted)]">
          Če se težava ponavlja, nam pišite na{" "}
          <a
            href="mailto:podpora@geopodatki.si"
            className="font-semibold text-[var(--gp-ink)] underline-offset-4 hover:text-[var(--gp-accent)] hover:underline"
          >
            podpora@geopodatki.si
          </a>
          .
        </p>
      </div>
    </section>
  )
}
