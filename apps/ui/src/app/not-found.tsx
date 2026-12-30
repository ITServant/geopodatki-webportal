import type { Metadata } from "next"

export const metadata: Metadata = {
  title: "Stran ali parcela ni bila najdena | geopodatki.si",
  description:
    "Zahtevana stran ali parcela ne obstaja oziroma je bil naslov premaknjen. Odprite zemljevid, iskalnik parcel ali domačo stran.",
  robots: { index: false, follow: true },
}

export default function RootNotFound() {
  return (
    <html lang="sl">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex, follow" />
        <title>Stran ali parcela ni bila najdena | geopodatki.si</title>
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
            --gp-badge-bg: rgba(200, 67, 26, 0.08);
            --gp-badge-border: rgba(200, 67, 26, 0.28);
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
              --gp-badge-bg: rgba(249, 115, 22, 0.12);
              --gp-badge-border: rgba(249, 115, 22, 0.35);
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
            max-width: 620px;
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
            letter-spacing: 0.04em;
            background: var(--gp-badge-bg);
            color: var(--gp-accent);
            border: 1px solid var(--gp-badge-border);
            margin-bottom: 16px;
          }
          .dot {
            width: 7px;
            height: 7px;
            border-radius: 50%;
            background: var(--gp-accent);
          }
          h1 {
            margin: 0 0 12px;
            font-size: 28px;
            line-height: 1.2;
            letter-spacing: -0.025em;
          }
          p {
            margin: 0 0 28px;
            font-size: 15px;
            line-height: 1.6;
            color: var(--gp-ink-muted);
          }
          .actions {
            display: flex;
            flex-wrap: wrap;
            justify-content: center;
            gap: 10px;
            margin-bottom: 24px;
          }
          .btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            min-height: 44px;
            padding: 10px 20px;
            border-radius: 999px;
            font-size: 14px;
            font-weight: 600;
            text-decoration: none;
            transition: opacity 0.15s ease, background-color 0.15s ease;
          }
          .btn-primary {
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
          <div className="badge">
            <span className="dot" aria-hidden="true" />
            <span>404 · NI NAJDENO</span>
          </div>
          <h1>Stran ali parcela ni bila najdena</h1>
          <p>
            Naslov, ki ste ga odprli, ne obstaja, je nepopoln ali je bil
            premaknjen. Nadaljujte na zemljevidu ali poiščite parcelo prek
            iskalnika.
          </p>
          <div className="actions">
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/sl/zemljevid" className="btn btn-primary">
              Odpri zemljevid
            </a>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/sl/iskalnik" className="btn btn-secondary">
              Iskalnik parcel
            </a>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/sl" className="btn btn-secondary">
              Nazaj na domačo stran
            </a>
          </div>
          <p className="support">
            Potrebujete pomoč? Pišite nam na{" "}
            <a href="mailto:podpora@geopodatki.si">podpora@geopodatki.si</a>.
          </p>
        </main>
        <footer>ECO-VIVO d.o.o. · geopodatki.si</footer>
      </body>
    </html>
  )
}
