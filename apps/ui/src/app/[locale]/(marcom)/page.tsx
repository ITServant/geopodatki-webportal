import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"
import { Suspense } from "react"

import { MapPortalClient } from "./zemljevid/_components/MapPortalClient"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "geopodatki — Kataster, namenska raba in GZ-1C na enem mestu",
  description:
    "Takojšen naslovni in parcelni vpogled na interaktivnem zemljevidu Slovenije, brezplačni informativni povzetek brez prijave, georeferencirani DXF izvozi (D96/TM – EPSG:3794) in PDF poročila o nepremičnini.",
}

export default async function HomePage({
  params,
}: {
  params: Promise<{ locale: Locale }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  const dofArchiveEnabled = process.env.DOF_ARCHIVE_ENABLED === "true"

  return (
    <Suspense
      fallback={
        <div className="flex h-dvh w-full items-center justify-center bg-[var(--gp-bg)] text-sm text-[var(--gp-ink-muted)]">
          Nalaganje zemljevida Slovenije...
        </div>
      }
    >
      <MapPortalClient dofArchiveEnabled={dofArchiveEnabled} showIntroBanner />
    </Suspense>
  )
}
