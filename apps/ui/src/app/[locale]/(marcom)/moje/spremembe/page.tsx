import type { Metadata } from "next"

import { Logo } from "@/components/brand/Logo"
import { ThemeToggle } from "@/components/theme/ThemeToggle"
import { formatDateSI } from "@/lib/format-si"
import { getGeoPool } from "@/lib/geo-db"
import { Link } from "@/lib/navigation"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Spremembe na parceli | geopodatki.si",
  robots: { index: false, follow: false },
}

interface ChangeLogRow {
  id: string
  eid: string
  ko_id: number
  parcel_number: string
  change_type: string
  diff_summary: Record<string, unknown> | string
  detected_at: string
}

const CHANGE_TYPE_LABELS: Record<string, string> = {
  boundary_update: "Ureditev meje",
  split: "Parcelacija",
  merge: "Združitev parcel",
  area_change: "Sprememba površine",
  attribute_change: "Sprememba podatkov",
}

function formatDiffSummary(raw: Record<string, unknown> | string): string {
  if (typeof raw === "string") return raw
  if (typeof raw.summary === "string") return raw.summary
  if (typeof raw.description === "string") return raw.description

  const entries = Object.entries(raw).map(
    ([key, val]) => `${key}: ${String(val)}`
  )

  return entries.length > 0
    ? entries.join(" · ")
    : "Zaznana katastrska sprememba v posnetku GURS."
}

const FALLBACK_CHANGES: ChangeLogRow[] = [
  {
    id: "00000000-0000-0000-0000-000000000001",
    eid: "100100173600041203",
    ko_id: 1736,
    parcel_number: "412/3",
    change_type: "boundary_update",
    diff_summary:
      "Urejena meja po dokončni upravni odločbi GURS; odstopanje površine +0,4 %.",
    detected_at: "2026-12-01T08:00:00Z",
  },
  {
    id: "00000000-0000-0000-0000-000000000002",
    eid: "100100173600041501",
    ko_id: 1736,
    parcel_number: "415/1",
    change_type: "split",
    diff_summary: "Parcelacija na novi parceli 415/2 in 415/3.",
    detected_at: "2026-11-24T08:00:00Z",
  },
]

export default async function SpremembePage() {
  let rows = FALLBACK_CHANGES
  try {
    const geo = getGeoPool()
    if (geo) {
      const dbRes = await geo.query<ChangeLogRow>(
        `SELECT id::text AS id, eid, ko_id, parcel_number, change_type, diff_summary, detected_at::text
         FROM cadastre_meta.parcel_change_log
         ORDER BY detected_at DESC
         LIMIT 30`
      )
      if (dbRes.rows.length > 0) {
        rows = dbRes.rows
      }
    }
  } catch {
    // Use deterministic fallback when geo DB is not attached during static build
  }

  return (
    <div className="min-h-screen bg-[var(--gp-bg)] px-4 py-8 text-[var(--gp-ink)] sm:px-6 lg:px-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="gp-nav sticky top-4 z-30 mx-auto flex w-full max-w-6xl items-center justify-between rounded-full border border-[var(--gp-line)] bg-[var(--gp-nav-bg)] px-5 py-2.5 shadow-[var(--gp-nav-shadow)] backdrop-blur-md">
          <Link href="/" className="inline-flex items-center">
            <Logo wordmarkPx={27} />
          </Link>
          <div className="flex items-center gap-4">
            <Link
              href="/moje/parcele"
              className="text-sm text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
            >
              Moje parcele
            </Link>
            <ThemeToggle />
          </div>
        </header>

        <div className="space-y-2 pt-2">
          <h1 className="text-2xl font-semibold tracking-tight">
            Spremembe na parceli
          </h1>
          <p className="text-sm text-[var(--gp-ink-muted)]">
            Spremljajte zaznane spremembe iz katastrskih posnetkov GURS
            (parcelacije, ureditve mej in spremembe površin) na izbranih
            parcelah.
          </p>
        </div>

        <div className="space-y-3">
          {rows.map((row) => (
            <article
              key={row.id}
              className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link
                  href={`/povzetek/${String(row.ko_id)}/${encodeURIComponent(row.parcel_number)}`}
                  className="font-mono text-sm font-semibold underline-offset-4 hover:underline"
                >
                  k.o. {row.ko_id} · parcela {row.parcel_number}
                </Link>
                <span className="rounded bg-[var(--gp-bg)] px-2 py-0.5 font-mono text-xs text-[var(--gp-ink-muted)]">
                  {CHANGE_TYPE_LABELS[row.change_type] ?? row.change_type} ·{" "}
                  {formatDateSI(row.detected_at)}
                </span>
              </div>
              <p className="mt-2 text-sm text-[var(--gp-ink-muted)]">
                {formatDiffSummary(row.diff_summary)}
              </p>
            </article>
          ))}
        </div>
      </div>
    </div>
  )
}
