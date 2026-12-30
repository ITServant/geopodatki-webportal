"use client"

import * as Sentry from "@sentry/nextjs"
import { useEffect } from "react"

interface Props {
  readonly error: Error & { readonly digest?: string }
  readonly reset: () => void
}

export default function GlobalError({ error, reset }: Props) {
  useEffect(() => {
    Sentry.captureException(error)
  }, [error])

  return (
    <html lang="sl">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex, follow" />
        <title>Napaka pri nalaganju strani | geopodatki.si</title>
        <style>{`
          :root {
            color-scheme: light;
            --gp-bg: #FAFAF9;
            --gp-surface: #FFFFFF;
            --gp-surface-muted: #F1F5F9;
            --gp-ink: #0F172A;
            --gp-ink-muted: #475569;
            --gp-line: #E2E8F0;
            --gp-accent: #C8431A;
            --gp-accent-strong: #A83612;
            --gp-accent-contrast: #FFFFFF;
            --gp-danger-bg: rgba(185, 28, 28, 0.08);
            --gp-danger-border: rgba(185, 28, 28, 0.28);
            --gp-danger-ink: #991B1B;
            --gp-grid: rgba(148, 163, 184, 0.22);
          }
          @media (prefers-color-scheme: dark) {
            :root {
              color-scheme: dark;
              --gp-bg: #0B111A;
              --gp-surface: #131C2B;
              --gp-surface-muted: #1E293B;
              --gp-ink: #F8FAFC;
              --gp-ink-muted: #94A3B8;
              --gp-line: #1E293B;
              --gp-accent: #F97316;
              --gp-accent-strong: #EA580C;
              --gp-accent-contrast: #0B111A;
              --gp-danger-bg: rgba(248, 113, 113, 0.12);
              --gp-danger-border: rgba(248, 113, 113, 0.35);
              --gp-danger-ink: #FCA5A5;
              --gp-grid: rgba(148, 163, 184, 0.09);
            }
          }
          * { box-sizing: border-box; }
          body {
            margin: 0;
            min-height: 100vh;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            padding: 24px;
            font-family: "Manrope", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            background-color: var(--gp-bg);
            background-image:
              linear-gradient(to right, var(--gp-grid) 1px, transparent 1px),
              linear-gradient(to bottom, var(--gp-grid) 1px, transparent 1px);
            background-size: 40px 40px;
            color: var(--gp-ink);
          }
          .card {
            width: 100%;
            max-width: 560px;
            background: var(--gp-surface);
            border: 1px solid var(--gp-line);
            border-radius: 24px;
            padding: 40px 32px;
            text-align: center;
            box-shadow: 0 14px 36px -16px rgba(15, 23, 42, 0.2);
          }
          .brand {
            display: inline-flex;
            align-items: baseline;
            font-weight: 800;
            font-size: 22px;
            letter-spacing: -0.03em;
            line-height: 1;
            color: var(--gp-ink);
            text-decoration: none;
            margin-bottom: 24px;
          }
          .brand-mark {
            display: inline-flex;
            align-items: center;
            transform: translateY(0.09em);
            margin: 0 -0.045em 0 -0.015em;
          }
          .badge {
            display: inline-flex;
            align-items: center;
            gap: 8px;
            padding: 5px 14px;
            border-radius: 999px;
            font-family: "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
            font-size: 12px;
            font-weight: 600;
            letter-spacing: 0.02em;
            background: var(--gp-danger-bg);
            color: var(--gp-danger-ink);
            border: 1px solid var(--gp-danger-border);
            margin-bottom: 16px;
          }
          h1 {
            margin: 0 0 12px;
            font-size: 26px;
            line-height: 1.2;
            letter-spacing: -0.025em;
          }
          p {
            margin: 0 0 24px;
            font-size: 15px;
            line-height: 1.6;
            color: var(--gp-ink-muted);
          }
          .digest {
            display: inline-block;
            margin: 0 0 24px;
            padding: 8px 14px;
            border-radius: 12px;
            border: 1px solid var(--gp-line);
            background: var(--gp-surface-muted);
            font-family: "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
            font-size: 12px;
            color: var(--gp-ink-muted);
          }
          .actions {
            display: flex;
            flex-wrap: wrap;
            justify-content: center;
            gap: 12px;
            margin-bottom: 24px;
          }
          .btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            min-height: 44px;
            padding: 10px 22px;
            border-radius: 999px;
            font-size: 14px;
            font-weight: 600;
            text-decoration: none;
            cursor: pointer;
            transition: opacity 0.15s ease, background-color 0.15s ease;
          }
          .btn-primary {
            border: 0;
            background: var(--gp-accent-strong);
            color: var(--gp-accent-contrast);
          }
          .btn-primary:hover { background: var(--gp-accent); }
          .btn-secondary {
            border: 1px solid var(--gp-line);
            background: var(--gp-surface);
            color: var(--gp-ink);
          }
          .btn-secondary:hover { background: var(--gp-surface-muted); }
          .support {
            font-size: 13px;
            color: var(--gp-ink-muted);
            margin: 0;
          }
          .support a {
            color: var(--gp-ink);
            font-weight: 600;
            text-decoration: none;
          }
          .support a:hover {
            color: var(--gp-accent);
            text-decoration: underline;
          }
          footer {
            margin-top: 20px;
            font-size: 12px;
            color: var(--gp-ink-muted);
            text-align: center;
          }
        `}</style>
      </head>
      <body>
        <main className="card">
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/sl" className="brand" aria-label="geopodatki.si">
            <span>ge</span>
            <span className="brand-mark">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M 20.42 13.18 A 8.5 8.5 0 1 1 10.82 3.58"
                  stroke="currentColor"
                  strokeWidth="3.2"
                  strokeLinecap="butt"
                />
                <path
                  d="M 13.18 3.58 A 8.5 8.5 0 0 1 20.42 10.82"
                  stroke="var(--gp-accent)"
                  strokeWidth="3.2"
                  strokeLinecap="butt"
                />
                <circle cx="12" cy="12" r="2.8" fill="var(--gp-accent)" />
              </svg>
            </span>
            <span>podatki</span>
          </a>
          <br />
          <div className="badge">NAPAKA · 500</div>
          <h1>Pri nalaganju strani je prišlo do napake</h1>
          <p>
            Prišlo je do nepričakovane tehnične težave. Poskusite stran ponovno
            naložiti ali se vrnite na domačo stran.
          </p>
          {error.digest ? (
            <div className="digest">Referenca napake: {error.digest}</div>
          ) : null}
          <div className="actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                reset()
              }}
            >
              Poskusi znova
            </button>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/sl" className="btn btn-secondary">
              Domača stran
            </a>
          </div>
          <p className="support">
            Če se težava ponavlja, nam pišite na{" "}
            <a href="mailto:podpora@geopodatki.si">podpora@geopodatki.si</a>.
          </p>
        </main>
        <footer>ECO-VIVO d.o.o. · geopodatki.si</footer>
      </body>
    </html>
  )
}
