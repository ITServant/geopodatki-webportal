import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { Logo } from "@/components/brand/Logo"
import { ThemeToggle } from "@/components/theme/ThemeToggle"
import { loadMdxDocument } from "@/lib/mdx-content"
import { Link } from "@/lib/navigation"

export const dynamic = "force-static"

const pravnoDoc = loadMdxDocument("pravno")

export const metadata: Metadata = {
  title: `${pravnoDoc.frontmatter.title} | geopodatki.si`,
  description: pravnoDoc.frontmatter.description,
}

export default async function PravnoPage({
  params,
}: {
  params: Promise<{ locale: Locale }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  return (
    <div className="min-h-screen bg-[var(--gp-bg)] px-4 py-8 text-[var(--gp-ink)] sm:px-6 lg:px-8">
      <div className="mx-auto max-w-3xl space-y-7">
        <header className="gp-nav sticky top-4 z-30 mx-auto flex w-full max-w-6xl items-center justify-between rounded-full border border-[var(--gp-line)] bg-[var(--gp-nav-bg)] px-5 py-2.5 shadow-[var(--gp-nav-shadow)] backdrop-blur-md">
          <Link href="/" className="inline-flex items-center">
            <Logo wordmarkPx={27} />
          </Link>
          <ThemeToggle />
        </header>

        <div className="pt-4">
          <Link
            href="/"
            className="inline-block font-mono text-sm font-medium text-[var(--gp-accent)] hover:underline"
          >
            ← Nazaj na geopodatki.si
          </Link>
        </div>

        <h1 className="text-[clamp(2.35rem,4.8vw,3.65rem)] leading-[1.08] font-extrabold tracking-[-0.025em] text-[var(--gp-ink)]">
          {pravnoDoc.frontmatter.title}
        </h1>

        {pravnoDoc.sections.map((section) => (
          <section
            key={section.heading}
            className="space-y-3 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm"
          >
            {section.heading ? (
              <h2 className="text-[clamp(1.65rem,3vw,2.25rem)] leading-tight font-bold text-[var(--gp-ink)]">
                {section.heading}
              </h2>
            ) : null}
            {section.paragraphs.map((paragraph) => (
              <p
                key={`${section.heading}-${paragraph.slice(0, 24)}`}
                className="text-[1.125rem] leading-[1.6] text-[var(--gp-ink-muted)]"
              >
                {paragraph}
              </p>
            ))}
          </section>
        ))}

        <footer className="border-t border-[var(--gp-line)] pt-4 text-sm text-[var(--gp-ink-muted)]">
          Developed by ITServant | Engineered. Deployed. Served.
        </footer>
      </div>
    </div>
  )
}
