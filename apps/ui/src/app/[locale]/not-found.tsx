import { LinkBreak2Icon } from "@radix-ui/react-icons"
import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { Link } from "@/lib/navigation"

export const metadata: Metadata = {
  title: "Stran ni najdena | geopodatki.si",
  description:
    "Zahtevana stran ne obstaja. Vrnite se na zemljevid ali iskalnik.",
}

export default async function NotFound() {
  const t = await getTranslations("errors.notFound")

  return (
    <div className="min-h-screen bg-[var(--gp-bg)] text-[var(--gp-ink)]">
      <MarcomHeader />
      <div className="mx-auto flex min-h-[calc(100dvh-14rem)] max-w-3xl flex-col items-center justify-center gap-4 px-4 py-12 text-center">
        <LinkBreak2Icon className="size-8 text-[var(--gp-accent)]" />
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
          {t("title")}
        </h1>
        <p className="text-sm text-[var(--gp-ink-muted)]">{t("description")}</p>
        <p className="text-sm text-[var(--gp-ink-muted)]">{t("solution")}</p>
        <Link
          className="rounded-full bg-[var(--gp-accent-strong)] px-5 py-2 text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)]"
          href="/"
        >
          {t("redirect")}
        </Link>
      </div>
      <div className="mx-auto max-w-5xl px-4 pb-8 sm:px-6 lg:px-8">
        <MarcomFooter />
      </div>
    </div>
  )
}
