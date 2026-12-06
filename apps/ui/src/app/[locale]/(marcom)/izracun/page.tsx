import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { IzracunClient } from "./_components/IzracunClient"

export const dynamic = "force-static"

export const metadata: Metadata = {
  title: "Kalkulator donosnosti investicije | geopodatki.si",
  description:
    "Javni kalkulator donosnosti zemljiške investicije z nastavljivimi stroški in prihodki (vaše predpostavke).",
}

export default async function IzracunPage({
  params,
}: {
  params: Promise<{ locale: Locale }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  return <IzracunClient />
}
