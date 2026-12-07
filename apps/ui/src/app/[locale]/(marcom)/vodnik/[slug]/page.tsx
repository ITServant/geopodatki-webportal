import fs from "node:fs/promises"
import path from "node:path"

import type { Metadata } from "next"
import { notFound } from "next/navigation"
import type { ReactNode } from "react"

import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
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
  [
    "zakaj-ne-prikazujemo-lastnikov-ezk",
    {
      title:
        "Zakaj ne prikazujemo lastnikov parcel in kako jih preverite v eZK",
      description:
        "Pojasnilo glede varstva osebnih podatkov (GDPR in ZVOP-2), povezovanja parcel prek STAVBE_PARCELE ter navodila za uradni vpogled v Elektronsko zemljiško knjigo (eZK).",
    },
  ],
])

function renderInlineMarkdown(text: string): ReactNode[] {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g)

  return tokens.map((token, idx) => {
    if (token.startsWith("**") && token.endsWith("**")) {
      return (
        <strong key={idx} className="font-semibold text-[var(--gp-ink)]">
          {token.slice(2, -2)}
        </strong>
      )
    }
    if (token.startsWith("`") && token.endsWith("`")) {
      return (
        <code
          key={idx}
          className="rounded bg-[var(--gp-bg)] px-1.5 py-0.5 font-mono text-xs"
        >
          {token.slice(1, -1)}
        </code>
      )
    }
    const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token)
    if (linkMatch) {
      const label = linkMatch[1] ?? ""
      const href = linkMatch[2] ?? "/"

      return (
        <Link
          key={idx}
          href={href}
          className="font-medium text-[var(--gp-accent)] underline underline-offset-4"
        >
          {label}
        </Link>
      )
    }

    return token
  })
}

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

  const body = raw.replace(/^---[\s\S]*?---\s*/, "").trim()
  const blocks = body
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter((b) => b.length > 0 && !b.startsWith("# "))

  return (
    <div className="min-h-screen bg-[var(--gp-bg)] text-[var(--gp-ink)]">
      <MarcomHeader />
      <div className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        <article className="space-y-4 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6">
          <h1 className="text-2xl font-semibold tracking-tight">
            {guide.title}
          </h1>
          <p className="text-sm text-[var(--gp-ink-muted)]">
            {guide.description}
          </p>
          <div className="space-y-4 border-t border-[var(--gp-line)] pt-4 text-sm leading-relaxed text-[var(--gp-ink-muted)]">
            {blocks.map((block, idx) => {
              const lines = block.split("\n").map((l) => l.trim())
              if (lines.every((l) => l.startsWith("- "))) {
                return (
                  <ul key={idx} className="list-disc space-y-2 pl-5">
                    {lines.map((l, liIdx) => (
                      <li key={liIdx}>{renderInlineMarkdown(l.slice(2))}</li>
                    ))}
                  </ul>
                )
              }
              if (lines.every((l) => /^\d+\.\s+/.test(l))) {
                return (
                  <ol key={idx} className="list-decimal space-y-2 pl-5">
                    {lines.map((l, liIdx) => (
                      <li key={liIdx}>
                        {renderInlineMarkdown(l.replace(/^\d+\.\s+/, ""))}
                      </li>
                    ))}
                  </ol>
                )
              }

              return <p key={idx}>{renderInlineMarkdown(block)}</p>
            })}
          </div>
        </article>

        <MarcomFooter />
      </div>
    </div>
  )
}
