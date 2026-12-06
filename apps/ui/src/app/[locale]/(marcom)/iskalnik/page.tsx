import { PRIMER_PRIKAZA_PARCELS } from "@itservant/mod-cadastre"
import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { IskalnikClient } from "./_components/IskalnikClient"

export const dynamic = "force-static"

export const metadata: Metadata = {
  title: "Iskalnik parcel po merilih | geopodatki.si",
  description:
    "Filtrirajte slovenske parcele po namenski rabi, površini, urejenosti meje, naklonu in najmanjšem včrtanem pravokotniku.",
}

export default async function IskalnikPage({
  params,
}: {
  params: Promise<{ locale: Locale }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  const initialResults = PRIMER_PRIKAZA_PARCELS.map((p) => ({
    eid: p.eid,
    ko_id: p.koId,
    ko_name: p.koName,
    parcel_number: p.parcelNumber,
    municipality: p.municipality,
    area_official_m2: p.areaOfficialM2,
    boundary_status: p.boundaryStatus,
  }))

  return <IskalnikClient initialResults={initialResults} />
}
