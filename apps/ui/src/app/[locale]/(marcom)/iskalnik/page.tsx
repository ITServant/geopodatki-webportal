import { PRIMER_PRIKAZA_PARCELS } from "@itservant/mod-cadastre"
import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { IskalnikClient } from "./_components/IskalnikClient"

export const dynamic = "force-static"

export const metadata: Metadata = {
  title: "Kriterijski iskalnik parcel | geopodatki.si",
  description:
    "Filtrirajte slovenske parcele po občini, katastrski občini, namenski rabi, površini, urejenosti meje, naklonu in najmanjšem včrtanem pravokotniku.",
  robots: { index: false, follow: true },
}

export default async function IskalnikPage({
  params,
}: {
  params: Promise<{ locale: Locale }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  const initialResults = PRIMER_PRIKAZA_PARCELS.map((p) => {
    const primaryNrp = p.nrpSplit[0] ?? null

    return {
      eid: p.eid,
      ko_id: p.koId,
      ko_name: p.koName,
      parcel_number: p.parcelNumber,
      municipality: p.municipality,
      area_official_m2: p.areaOfficialM2,
      boundary_status: p.boundaryStatus,
      nrp_code: primaryNrp?.code ?? null,
      nrp_label: primaryNrp?.label ?? null,
      avg_slope_pct: p.koId === 1736 ? 2.4 : 8.5,
    }
  })

  return <IskalnikClient initialResults={initialResults} />
}
