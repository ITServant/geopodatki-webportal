import fs from "node:fs/promises"
import path from "node:path"

import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { Logo } from "@/components/brand/Logo"
import { ThemeToggle } from "@/components/theme/ThemeToggle"
import { Link } from "@/lib/navigation"

const GUIDES = new Map([
  [
    "preverjanje-pred-legalizacijo-gz-1c",
    {
      title: "Preverjanje nepremičnine pred legalizacijo po GZ-1C",
      description:
        "Kaj morate preveriti v katastru nepremičnin, prostorskih aktih OPN in mnenjih mnenjedajalcev pred začetkom postopka legalizacije.",
    },
  ],
  [
    "urejena-meja-in-odstopanje-povrsine",
    {
      title: "Urejena meja in odstopanje površine parcele",
      description:
        "Zakaj se uradna površina v katastru razlikuje od geometrijske površine in kdaj je priporočljiva geodetska ureditev meje.",
    },
  ],
])

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const { slug } = await params
  const guide = GUIDES.get(slug)
  if (!guide) {
    return { title: "Vodnik | geopodatki.si" }
  }

  return {
    title: `${guide.title} | geopodatki.si`,
    description: guide.description,
  }
}

export default async function VodnikGuidePage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const guide = GUIDES.get(slug)
  if (!guide) {
    notFound()
  }

  const mdxPath = path.join(process.cwd(), "content", "vodnik", `${slug}.mdx`)
  let raw = ""
  try {
    raw = await fs.readFile(mdxPath, "utf8")
  } catch {
    notFound()
  }

  const body = raw.replace(/^---[\s\S]*?---\s*/, "")

  return (
    <div className="min-h-screen bg-[var(--gp-bg)] px-4 py-8 text-[var(--gp-ink)] sm:px-6 lg:px-8">
      <div className="mx-auto max-w-3xl space-y-6">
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
              href="/iskalnik"
              className="text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
            >
              Iskalnik
            </Link>
            <ThemeToggle />
          </div>
        </header>

        <article className="space-y-4 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6">
          <h1 className="text-2xl font-semibold tracking-tight">
            {guide.title}
          </h1>
          <p className="text-sm text-[var(--gp-ink-muted)]">
            {guide.description}
          </p>
          <div className="space-y-3 border-t border-[var(--gp-line)] pt-4 text-sm leading-relaxed whitespace-pre-wrap text-[var(--gp-ink)]">
            {body}
          </div>
        </article>
      </div>
    </div>
  )
}
