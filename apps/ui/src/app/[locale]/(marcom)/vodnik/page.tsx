import fs from "node:fs/promises"
import path from "node:path"

import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { formatDateSI } from "@/lib/format-si"
import { Link } from "@/lib/navigation"

export const metadata: Metadata = {
  title: "Vodnik po predpisih in katastru | geopodatki.si",
  description:
    "Strokovni vodiči za preverjanje nepremičnin, ureditev meje, GZ-1C legalizacijo in občinske prostorske akte.",
}

interface SearchIndexDoc {
  slug: string
  title: string
  description: string
  updatedAt: string
  category: string
}

async function loadVodnikDocs(): Promise<SearchIndexDoc[]> {
  try {
    const indexPath = path.join(process.cwd(), "public", "search-index.json")
    const raw = await fs.readFile(indexPath, "utf8")
    const parsed = JSON.parse(raw) as { documents?: SearchIndexDoc[] }

    return (parsed.documents ?? []).filter((doc) => doc.category === "vodnik")
  } catch {
    return []
  }
}

export default async function VodnikIndexPage({
  params,
}: {
  params: Promise<{ locale: Locale }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  const docs = await loadVodnikDocs()

  return (
    <div className="min-h-screen bg-[var(--gp-bg)] px-4 py-8 text-[var(--gp-ink)] sm:px-6 lg:px-8">
      <div className="mx-auto max-w-4xl space-y-8">
        <MarcomHeader />

        <div className="space-y-2 pt-2">
          <h1 className="text-3xl font-semibold tracking-tight">
            Vodnik po predpisih in katastru
          </h1>
          <p className="text-sm text-[var(--gp-ink-muted)]">
            Praktična pojasnila glede katastra nepremičnin, urejenosti meje ter
            postopkov po Gradbenem zakonu (GZ-1C).
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {docs.map((doc) => (
            <Link
              key={doc.slug}
              href={`/vodnik/${doc.slug}`}
              className="flex flex-col justify-between rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5 transition hover:border-[var(--gp-accent)]"
            >
              <div className="space-y-2">
                <h2 className="text-lg font-semibold text-[var(--gp-ink)]">
                  {doc.title}
                </h2>
                <p className="text-sm text-[var(--gp-ink-muted)]">
                  {doc.description}
                </p>
              </div>
              <p className="mt-4 font-mono text-xs text-[var(--gp-ink-muted)]">
                Posodobljeno: {formatDateSI(doc.updatedAt)}
              </p>
            </Link>
          ))}
        </div>

        <MarcomFooter />
      </div>
    </div>
  )
}
