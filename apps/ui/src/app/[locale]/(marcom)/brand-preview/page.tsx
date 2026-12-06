import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { GeopodatkiMark, Logo, type LogoVariant } from "@/components/brand/Logo"
import { Link } from "@/lib/navigation"

export const dynamic = "force-static"

export const metadata: Metadata = {
  title: "Primerjava znakov | geopodatki.si",
  robots: { index: false, follow: false },
}

const VARIANTS: {
  id: LogoVariant
  title: string
  notes: string
}[] = [
  {
    id: "benchmark",
    title: "Varianta A — Geodetski reper (Benchmark Crosshair)",
    notes:
      "Krepak zunanji obroč, usklajen z debelino Manrope 800, zunanje črtice S/V/J/Z in sredinska točka v poudarku.",
  },
  {
    id: "prism",
    title: "Varianta B — Triangulacijska prizma (Prism Target)",
    notes:
      "Zunanji obroč z diagonalnimi 45° zarezami okoli notranjega tarčnega obroča za visoko razpoznavnost pri 16 px.",
  },
  {
    id: "monument",
    title: "Varianta C — Mejni kamen (Cadastral Corner Monument)",
    notes:
      "Zaobljen mejniški kvadrat z vogalnima kotnikoma in sredinsko geodetsko točko.",
  },
  {
    id: "horizon",
    title: "Varianta D — Deljeni horizont (Split-Horizon Datum Target)",
    notes:
      "Dvobarvni ločni obroč z močnim kontrastom med zgornjo in spodnjo poloblo pri majhnih favikonih.",
  },
]

function VariantShowcaseCard({
  variant,
  theme,
}: {
  variant: (typeof VARIANTS)[number]
  theme: "light" | "dark"
}) {
  return (
    <div
      data-theme={theme}
      className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-6 text-[var(--gp-ink)] shadow-sm"
    >
      <div className="mb-4 flex items-center justify-between border-b border-[var(--gp-line)] pb-3">
        <span className="text-sm font-semibold">{variant.title}</span>
        <span className="rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface)] px-2.5 py-0.5 font-mono text-xs text-[var(--gp-ink-muted)]">
          {theme === "light" ? "Svetla tema" : "Temna tema"}
        </span>
      </div>

      {/* 56px display scale */}
      <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5">
        <p className="mb-2 font-mono text-xs text-[var(--gp-ink-muted)]">
          Prikazni napis (56 px)
        </p>
        <div className="overflow-x-auto py-1">
          <Logo variant={variant.id} wordmarkPx={56} />
        </div>
      </div>

      {/* 28px navbar scale + 32px / 16px favicons */}
      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-4">
          <p className="mb-2 font-mono text-xs text-[var(--gp-ink-muted)]">
            Glava strani (28 px)
          </p>
          <Logo variant={variant.id} wordmarkPx={28} />
        </div>

        <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-4">
          <p className="mb-2 font-mono text-xs text-[var(--gp-ink-muted)]">
            Favikon (32 px in 16 px)
          </p>
          <div className="flex items-center gap-4">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)]">
              <GeopodatkiMark size={32} variant={variant.id} />
            </span>
            <span className="inline-flex h-7 w-7 items-center justify-center rounded border border-[var(--gp-line)] bg-[var(--gp-bg)]">
              <GeopodatkiMark size={16} variant={variant.id} />
            </span>
          </div>
        </div>
      </div>

      <p className="mt-3 text-sm leading-[1.6] text-[var(--gp-ink-muted)]">
        {variant.notes}
      </p>
    </div>
  )
}

export default async function BrandPreviewPage({
  params,
}: {
  params: Promise<{ locale: Locale }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  return (
    <div className="min-h-screen bg-[var(--gp-bg)] px-4 py-10 text-[var(--gp-ink)] sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--gp-line)] pb-6">
          <div>
            <h1 className="text-[clamp(2.35rem,4.8vw,3.65rem)] leading-[1.08] font-extrabold tracking-[-0.025em]">
              Primerjava logotipov geopodatki.si
            </h1>
            <p className="mt-2 text-[1.125rem] leading-[1.6] text-[var(--gp-ink-muted)]">
              Štiri vektorske različice znaka v svetlem in temnem načinu.
            </p>
          </div>
          <Link
            href="/"
            className="rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-4 py-2 text-sm font-semibold text-[var(--gp-ink)] hover:border-[var(--gp-accent)]"
          >
            ← Nazaj na naslovnico
          </Link>
        </div>

        <div className="space-y-8">
          {VARIANTS.map((variant) => (
            <div
              key={variant.id}
              className="grid grid-cols-1 gap-6 lg:grid-cols-2"
            >
              <VariantShowcaseCard variant={variant} theme="light" />
              <VariantShowcaseCard variant={variant} theme="dark" />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
