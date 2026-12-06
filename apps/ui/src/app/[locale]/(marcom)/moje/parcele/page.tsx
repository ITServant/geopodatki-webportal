import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { MojeParceleClient } from "./_components/MojeParceleClient"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Moje parcele | geopodatki.si",
  robots: { index: false, follow: false },
}

export default async function MojeParcelePage({
  params,
}: {
  params: Promise<{ locale: Locale }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  return <MojeParceleClient />
}
