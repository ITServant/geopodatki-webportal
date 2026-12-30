import {
  PROVENANCE_MISSING,
  STALE_DATASET_NOTICE_SL,
  USER_BUNDLE_SCOPE_BANNER_SL,
  cleanOpnArticleBody,
  formatDeepOpnPartialDisclosureSl,
  formatOpnArticleHeading,
  parseSubjectKey,
  type DatasetKey,
  type ProtectionRegimeRecord,
} from "@itservant/mod-cadastre"

import type { PdfBlock, PdfSection, ReportV4Input } from "./types"
import { sanitizePdfV4Text } from "./typography"

function fmtDateSlPravopis(raw: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw.trim())
  if (!m) return raw

  return `${Number(m[3])}. ${Number(m[2])}. ${m[1]}`
}

function fmtCutoffLabelSl(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed) return null

  return trimmed.replaceAll(/(\d{4})-(\d{2})-(\d{2})/g, (_, y, m, d) => {
    return `${Number(d)}. ${Number(m)}. ${y}`
  })
}

function fmtInt(val: number): string {
  const rounded = Math.round(val)
  const sign = rounded < 0 ? "−" : ""
  const digits = Math.abs(rounded)
    .toString()
    .replaceAll(/\B(?=(\d{3})+(?!\d))/g, ".")

  return `${sign}${digits}`
}

function fmtEurInt(val: number): string {
  return `${fmtInt(val)} €`
}

function translateRadonSl(raw: string): string {
  const norm = raw.trim().toLowerCase()
  if (norm === "low") return "nizko"
  if (norm === "moderate" || norm === "medium") return "zmerno"
  if (norm === "high") return "visoko"

  return raw
}

function fmtDecimal(val: number, decimals = 1): string {
  return val.toLocaleString("sl-SI", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    useGrouping: "always",
  } as unknown as Intl.NumberFormatOptions)
}

function fmtAreaM2(val: number): string {
  return `${val.toLocaleString("sl-SI", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
    useGrouping: "always",
  } as unknown as Intl.NumberFormatOptions)} m²`
}

function safeStr(
  val: string | null | undefined,
  fallback = "Podatek ni na voljo"
): string {
  if (!val) return fallback
  const trimmed = sanitizePdfV4Text(val)
  if (
    !trimmed ||
    trimmed === "UNKNOWN" ||
    trimmed === "null" ||
    trimmed === "NaN"
  ) {
    return fallback
  }

  return trimmed
}

function formatFloorsSl(n: number): string {
  const abs = Math.abs(Math.trunc(n))
  const mod100 = abs % 100
  const mod10 = abs % 10
  if (mod100 === 1 || (mod10 === 1 && mod100 !== 11)) {
    return `${String(abs)} etaža`
  }
  if (mod100 === 2 || (mod10 === 2 && mod100 !== 12)) {
    return `${String(abs)} etaži`
  }
  if (
    (mod100 === 3 || mod100 === 4 || mod10 === 3 || mod10 === 4) &&
    mod100 !== 13 &&
    mod100 !== 14
  ) {
    return `${String(abs)} etaže`
  }

  return `${String(abs)} etaž`
}

const DATASET_LABEL_SL: Record<string, string> = {
  GURS_KN_PARCELE: "GURS Kataster nepremičnin — parcele",
  GURS_KN_STAVBE: "GURS Kataster nepremičnin — stavbe",
  GURS_KN_DELI_STAVB: "GURS Kataster nepremičnin — deli stavb",
  GURS_KN_PROSTORI: "GURS Kataster nepremičnin — prostori",
  GURS_KN_155: "GURS Kataster nepremičnin — omejitve/soglasja (KN 155)",
  GURS_KN_156: "GURS Kataster nepremičnin — posebni režimi (KN 156)",
  GURS_KN_124: "GURS Kataster nepremičnin — bonitete zemljišč (KN 124)",
  GURS_EV_361: "GURS Evidenca vrednotenja (EV 361)",
  GURS_EMV_128: "GURS Vrednostne cone množičnega vrednotenja (EMV 128)",
  MNVP_OPN_NRP: "MNVP Prostorski informacijski sistem (NRP / OPN)",
  ZVKD_EVRD_RNPD: "MK / ZVKD — kulturna dediščina (eVRD)",
  DRSV_POPLAVE_VODE: "DRSV Poplavna in vodovarstvena območja",
  ARSO_POTRES_NARAVA: "ARSO Potresna in naravovarstvena območja",
  ZGS_GOZDOVI: "ZGS Gozdni prostor",
  MKGP_GERK_RABA: "MKGP Raba kmetijskih zemljišč (GERK)",
  GURS_ZKGJI: "GURS Zbirni kataster gospodarske javne infrastrukture",
  GURS_DMR: "GURS Digitalni model reliefa (DMR)",
  GURS_ETN_SALES: "GURS Evidenca trga nepremičnin — prodaje",
  GURS_ETN_RENTALS: "GURS Evidenca trga nepremičnin — najemi",
  GURS_REN: "GURS Evidenca vrednotenja / cone (EV 361 / EMV 128)",
  GURS_EI: "MOPE Register energetskih izkaznic (EIz)",
  ZCES2_ROAD_CORRIDORS: "DRSI / ZCes-2 — cestni koridorji",
}

const SEVERITY_LABEL_SL: Record<string, string> = {
  high: "visoka omejitev",
  caution: "pozornost",
  info: "informativno",
}

const CONFIDENCE_LABEL_SL: Record<string, string> = {
  high: "visoka zanesljivost",
  medium: "srednja zanesljivost",
  low: "nizka zanesljivost",
}

const TIER_LABEL_SL: Record<string, string> = {
  spomenik: "kulturni spomenik",
  vplivno_obmocje: "vplivno območje",
  varstveno_obmocje: "varstveno območje",
}

const UTILITY_LABEL_SL: Record<string, string> = {
  water: "Vodovod",
  wastewater: "Kanalizacija",
  electricity: "Elektrika",
  road: "Cestni priključek",
  gas: "Plinovod",
  district_heating: "Daljinsko ogrevanje",
  telecom: "Telekomunikacije",
  other: "Ostala infrastruktura",
}

export interface BuiltTemplateSections {
  sections: PdfSection[]
  appendixRegimes: ProtectionRegimeRecord[]
}

/**
 * Builds archetype-aware composable sections for the 3-pass PDF v4 layout engine.
 * Enforces INV-06 (no template-side arithmetic), INV-07 (no UNKNOWN/null/NaN),
 * and Appendix A overflow (>3 regimes).
 */
export function buildReportV4Sections(
  input: ReportV4Input
): BuiltTemplateSections {
  const sections: PdfSection[] = []
  const parsedKey = parseSubjectKey(input.subjectKey)
  const isApartment = input.archetype === "STANOVANJE"

  // 1. User-scoped bundle notice if applicable (ADR-04)
  if (parsedKey.isUserScopedBundle) {
    sections.push({
      id: "user_bundle_notice",
      titleSl: "Opozorilo glede obsega parcel",
      datasetKey: "GURS_KN_PARCELE",
      blocks: [
        {
          id: "bundle-callout",
          kind: "callout",
          datasetKey: "GURS_KN_PARCELE",
          calloutTitle: USER_BUNDLE_SCOPE_BANNER_SL,
          calloutBody:
            "Dodatne parcele so vključene na podlagi uporabniške izbire in niso del uradno registrirane katastrske stavbe.",
        },
      ],
    })
  }

  // 2. Archetype-specific core sections
  if (isApartment) {
    const unit = input.apartmentUnit
    const aptBlocks: PdfBlock[] = [
      {
        id: "apt-heading",
        kind: "heading",
        datasetKey: "GURS_KN_DELI_STAVB",
        keepWithNext: true,
        textLines: ["Evidentirane stavbe in deli stavb"],
      },
    ]

    if (unit?.pdfBannerSl) {
      aptBlocks.push({
        id: "apt-prostori-banner",
        kind: "callout",
        datasetKey: "GURS_KN_PROSTORI",
        calloutTitle: "Omejeni podatki o prostorih",
        calloutBody: unit.pdfBannerSl,
      })
    }

    aptBlocks.push({
      id: "apt-meta-floor",
      kind: "table_row",
      datasetKey: "GURS_KN_DELI_STAVB",
      tableCells: [
        "Etaža in dvigalo",
        `${safeStr(input.floorLabelSl, "Ni podatka")} · Dvigalo: ${input.hasElevator === true ? "Da" : input.hasElevator === false ? "Ne" : "Ni podatka"}`,
      ],
    })

    if (unit) {
      aptBlocks.push({
        id: "apt-usable-area",
        kind: "table_row",
        datasetKey: "GURS_KN_DELI_STAVB",
        tableCells: [
          unit.officialUsableLabelSl,
          unit.officialUsableAreaM2 != null
            ? fmtAreaM2(unit.officialUsableAreaM2)
            : "Ni podatka",
        ],
      })
      if (unit.officialNetAreaM2 != null) {
        aptBlocks.push({
          id: "apt-net-area",
          kind: "table_row",
          datasetKey: "GURS_KN_DELI_STAVB",
          tableCells: [
            "Neto tlorisna površina",
            fmtAreaM2(unit.officialNetAreaM2),
          ],
        })
      }

      if (unit.rooms.length > 0) {
        for (const room of unit.rooms) {
          aptBlocks.push({
            id: `apt-room-${room.prostorId}`,
            kind: "table_row",
            datasetKey: "GURS_KN_PROSTORI",
            tableCells: [
              safeStr(room.roomLabelSl),
              room.areaM2 != null ? fmtAreaM2(room.areaM2) : "—",
            ],
          })
        }
      }
    }

    sections.push({
      id: "apartment_unit_profile",
      titleSl: "Profil stanovanja",
      datasetKey: "GURS_KN_DELI_STAVB",
      blocks: aptBlocks,
    })

    // Building renovation & seismic era & ZVEtL
    const bldgBlocks: PdfBlock[] = [
      {
        id: "apt-bldg-heading",
        kind: "heading",
        datasetKey: "GURS_KN_STAVBE",
        keepWithNext: true,
        textLines: ["Stavba, prenove ovoja, potresna era in ZVEtL"],
      },
      {
        id: "apt-renovation-roof",
        kind: "table_row",
        datasetKey: "GURS_KN_STAVBE",
        tableCells: [
          "Obnova strehe / fasade / oken",
          `Streha: ${input.renovationTimeline?.roofYear ?? "ni podatka"} · Fasada: ${input.renovationTimeline?.facadeYear ?? "ni podatka"} · Okna: ${input.renovationTimeline?.windowsYear ?? "ni podatka"}`,
        ],
      },
      {
        id: "apt-seismic",
        kind: "table_row",
        datasetKey: "ARSO_POTRES_NARAVA",
        tableCells: [
          "Potresno-konstrukcijska era",
          safeStr(input.seismicEraLabelSl, "Po letu izgradnje stavbe"),
        ],
      },
    ]

    if (input.zvetlRisk?.triggered && input.zvetlRisk.noticeSl) {
      bldgBlocks.push({
        id: "apt-zvetl-callout",
        kind: "callout",
        datasetKey: "GURS_KN_STAVBE",
        calloutTitle: "Opozorilo ZVEtL (funkcionalno zemljišče)",
        calloutBody: input.zvetlRisk.noticeSl,
        claim: input.zvetlRisk.claim,
      })
    }

    sections.push({
      id: "apartment_building_risks",
      titleSl: "Stavba in tveganja etažne lastnine",
      datasetKey: "GURS_KN_STAVBE",
      blocks: bldgBlocks,
    })

    // ETN comparables (sales & rentals)
    const etnBlocks: PdfBlock[] = [
      {
        id: "apt-etn-heading",
        kind: "heading",
        datasetKey: "GURS_ETN_SALES",
        keepWithNext: true,
        textLines: ["Primerljivi tržni posli (GURS ETN / GURS REN)"],
      },
    ]

    for (const band of [input.etnSales, input.etnRentals]) {
      if (!band) continue
      const label = band.pipeline === "sales" ? "Prodaje (ETN)" : "Najemi (ETN)"
      const valueText =
        !band.suppressed && band.medianEurM2 != null
          ? `Mediana ${fmtInt(band.medianEurM2)} €/m² (IQR ${fmtInt(band.p25EurM2 ?? 0)} – ${fmtInt(band.p75EurM2 ?? 0)} €/m², n = ${fmtInt(band.sampleCount)}, radij ${fmtInt(band.radiusUsedM ?? 0)} m)`
          : band.renFallback?.renValueEurM2 != null
            ? `${band.suppressionReasonSl ?? ""} GURS REN: ${fmtInt(band.renFallback.renValueEurM2)} €/m²`
            : safeStr(band.suppressionReasonSl, "Podatek ni na voljo")

      etnBlocks.push({
        id: `etn-row-${band.pipeline}`,
        kind: "table_row",
        datasetKey:
          band.pipeline === "sales" ? "GURS_ETN_SALES" : "GURS_ETN_RENTALS",
        tableCells: [label, valueText, band.badgeSl],
        claim: band.claim,
      })
    }

    sections.push({
      id: "apartment_etn_comparables",
      titleSl: "Tržna primerjava ETN",
      datasetKey: "GURS_ETN_SALES",
      blocks: etnBlocks,
    })

    if (input.investorMetrics) {
      const inv = input.investorMetrics
      const invBlocks: PdfBlock[] = [
        {
          id: "apt-investor-heading",
          kind: "heading",
          datasetKey: "GURS_ETN_RENTALS",
          keepWithNext: true,
          textLines: ["Investicijska analiza stanovanja (ETN donosnost)"],
        },
        {
          id: "apt-investor-yield",
          kind: "table_row",
          datasetKey: "GURS_ETN_RENTALS",
          tableCells: [
            "Bruto letna najemna donosnost",
            inv.grossRentalYieldPct != null
              ? `${fmtDecimal(inv.grossRentalYieldPct, 2)} %`
              : "Podatek ni na voljo",
          ],
        },
        {
          id: "apt-investor-payback",
          kind: "table_row",
          datasetKey: "GURS_ETN_SALES",
          tableCells: [
            "Ocenjena doba povračila",
            inv.paybackYears != null
              ? `${fmtDecimal(inv.paybackYears, 1)} let`
              : "Podatek ni na voljo",
          ],
        },
        {
          id: "apt-investor-percentile",
          kind: "table_row",
          datasetKey: "GURS_ETN_SALES",
          tableCells: [
            "Cenovni percentil v k. o. / disperzija (IQR)",
            `${inv.pricePercentileInKo != null ? `${String(Math.round(inv.pricePercentileInKo))}. percentil` : "—"} · disperzija ${inv.iqrMedianDispersionPct != null ? `${fmtDecimal(inv.iqrMedianDispersionPct, 1)} %` : "—"} (n = ${String(inv.sampleCount)})`,
          ],
        },
      ]
      sections.push({
        id: "apartment_investor_analysis",
        titleSl: "Investicijska analiza (ETN)",
        datasetKey: "GURS_ETN_RENTALS",
        blocks: invBlocks,
      })
    }
  } else {
    // Land / House / Agricultural / Commercial sections
    const nrpFormatted =
      input.nrpSplit && input.nrpSplit.length > 0
        ? input.nrpSplit
            .map(
              (n) =>
                `${n.code} – ${safeStr(n.labelSl, "namenska raba")} (${fmtDecimal(n.pct, 0)} %)`
            )
            .join("; ")
        : "Podatek o NRP v preverjanju"

    const areaValueStr =
      input.parcelAreaM2 != null
        ? input.buildableAreaM2 != null &&
          Math.abs(input.buildableAreaM2 - input.parcelAreaM2) >= 0.5
          ? `${fmtAreaM2(input.parcelAreaM2)} (zazidljivi del NRP: ${fmtAreaM2(input.buildableAreaM2)})`
          : fmtAreaM2(input.parcelAreaM2)
        : "Podatek ni na voljo"

    const landBlocks: PdfBlock[] = [
      {
        id: "land-heading",
        kind: "heading",
        datasetKey: "MNVP_OPN_NRP",
        keepWithNext: true,
        textLines: ["Zazidljivost, namenska raba (NRP) in odmiki priključkov"],
      },
      {
        id: "land-nrp-row",
        kind: "table_row",
        datasetKey: "MNVP_OPN_NRP",
        tableCells: ["Namenska raba prostora (NRP)", nrpFormatted],
      },
      {
        id: "land-area-row",
        kind: "table_row",
        datasetKey: "GURS_KN_PARCELE",
        tableCells: ["Površina obravnavanega predmeta", areaValueStr],
      },
      {
        id: "land-rects-row",
        kind: "table_row",
        datasetKey: "MNVP_OPN_NRP",
        tableCells: [
          "Včrtani pravokotnik (celoten / prost)",
          input.buildableRectWidthM != null &&
          input.buildableRectHeightM != null &&
          input.buildableRectAreaM2 != null
            ? `${fmtDecimal(input.buildableRectWidthM, 1)} m × ${fmtDecimal(input.buildableRectHeightM, 1)} m (${fmtAreaM2(input.buildableRectAreaM2)}) / prost ${input.freeRectAreaM2 != null ? fmtAreaM2(input.freeRectAreaM2) : "—"}`
            : `${input.buildableRectAreaM2 != null ? fmtAreaM2(input.buildableRectAreaM2) : "—"} / ${input.freeRectAreaM2 != null ? fmtAreaM2(input.freeRectAreaM2) : "—"}`,
        ],
      },
    ]

    if (input.joinedParcels && input.joinedParcels.length > 1) {
      landBlocks.push({
        id: "land-joined-parcels",
        kind: "table_row",
        datasetKey: "GURS_KN_PARCELE",
        tableCells: [
          `Združene parcele (${String(input.joinedParcels.length)})`,
          input.joinedParcels
            .map((lp) => {
              const statusPart = lp.boundaryStatusSl
                ? `, ${lp.boundaryStatusSl}`
                : ""

              return `${lp.parcelNumber} (${fmtAreaM2(lp.areaM2)}${statusPart})`
            })
            .join(" · "),
        ],
      })
    }

    if (input.buildableHeadroom) {
      const bh = input.buildableHeadroom
      landBlocks.push({
        id: "land-headroom-row",
        kind: "table_row",
        datasetKey: "MNVP_OPN_NRP",
        tableCells: [
          "Preostali dovoljeni tloris in BTP",
          `Tloris: ${bh.remainingFootprintM2 !== null ? fmtAreaM2(bh.remainingFootprintM2) : "—"} · BTP: ${bh.remainingGfaM2 !== null ? fmtAreaM2(bh.remainingGfaM2) : "—"} (obstoječi tloris ${fmtAreaM2(bh.existingFootprintM2)}, BTP ${fmtAreaM2(bh.existingGfaM2)})`,
        ],
      })
    }

    if (input.utilityConnectionBand) {
      const ub = input.utilityConnectionBand
      landBlocks.push({
        id: "land-utility-cost-band",
        kind: "table_row",
        datasetKey: "GURS_ZKGJI",
        tableCells: [
          "Okvirni strošek komunalnih priključkov",
          ub.totalMaxEur === 0
            ? "0 € (parcela je pozidana / priključki v neposredni bližini)"
            : `${fmtEurInt(ub.totalMinEur)} – ${fmtEurInt(ub.totalMaxEur)}`,
        ],
      })
    }

    if (input.fzPct != null) {
      landBlocks.push({
        id: "land-fz-row",
        kind: "table_row",
        datasetKey: "MNVP_OPN_NRP",
        tableCells: [
          "Faktor zazidanosti (FZ)",
          `${fmtDecimal(input.fzPct, 1)} %`,
        ],
      })
    }

    if (input.opnParameters) {
      const p = input.opnParameters
      const opnParts: [string, string][] = []
      if (p.fzMax != null && String(p.fzMax).trim() !== "") {
        opnParts.push(["Največji FZ (OPN)", safeStr(String(p.fzMax))])
      }
      if (p.fiMax != null && String(p.fiMax).trim() !== "") {
        opnParts.push(["Največji FI (OPN)", safeStr(String(p.fiMax))])
      }
      if (p.heightMax != null && String(p.heightMax).trim() !== "") {
        opnParts.push(["Dopustna višina (OPN)", safeStr(String(p.heightMax))])
      }
      if (p.setbackMinM != null && String(p.setbackMinM).trim() !== "") {
        const setbackStr = String(p.setbackMinM).trim()
        opnParts.push([
          "Minimalni odmik od meje (OPN)",
          setbackStr.endsWith("m") ? setbackStr : `${setbackStr} m`,
        ])
      }
      for (const [idx, [label, val]] of opnParts.entries()) {
        landBlocks.push({
          id: `land-opn-param-${String(idx)}`,
          kind: "table_row",
          datasetKey: "MNVP_OPN_NRP",
          tableCells: [label, val],
        })
      }
    }

    if (input.zkgjiDistances && input.zkgjiDistances.length > 0) {
      for (const util of input.zkgjiDistances) {
        const utilLabel =
          UTILITY_LABEL_SL[util.labelSl] ?? safeStr(util.labelSl)
        const operatorSuffix =
          util.operator && util.operator.trim().length > 0
            ? ` (${safeStr(util.operator)})`
            : ""
        landBlocks.push({
          id: `zkgji-${util.labelSl}`,
          kind: "table_row",
          datasetKey: "GURS_ZKGJI",
          tableCells: [
            `Komunalni vod (${utilLabel})`,
            `${safeStr(util.distanceLabelSl, "ni zaznano v bližini")}${operatorSuffix}`,
          ],
        })
      }
    }

    sections.push({
      id: "land_buildability_and_utilities",
      titleSl: "Zazidljivost in komunalna infrastruktura",
      datasetKey: "MNVP_OPN_NRP",
      blocks: landBlocks,
    })

    if (input.buildings && input.buildings.length > 0) {
      const bldgTableBlocks: PdfBlock[] = [
        {
          id: "bldg-table-heading",
          kind: "heading",
          datasetKey: "GURS_KN_STAVBE",
          keepWithNext: true,
          textLines: ["Evidentirane stavbe na parceli"],
        },
        {
          id: "bldg-table-header",
          kind: "table_row",
          datasetKey: "GURS_KN_STAVBE",
          isBold: true,
          keepWithNext: true,
          tableCells: [
            "Št. stavbe",
            "Vrsta, leto izgradnje, etažnost in tloris",
          ],
        },
        ...input.buildings.map((b, idx) => {
          const formatPartsCountSl = (n: number): string => {
            const mod100 = n % 100
            if (mod100 === 1) return "1 del stavbe"
            if (mod100 === 2) return "2 dela stavbe"
            if (mod100 === 3 || mod100 === 4) {
              return `${String(n)} deli stavbe`
            }

            return `${String(n)} delov stavbe`
          }
          const details = [
            safeStr(b.typeLabelSl, "Stavba"),
            b.yearBuilt ? `zgrajena ${String(b.yearBuilt)}` : null,
            b.floors != null && b.floors > 0 ? formatFloorsSl(b.floors) : null,
            b.footprintM2 != null ? `tloris ${fmtAreaM2(b.footprintM2)}` : null,
            b.partsCount != null ? formatPartsCountSl(b.partsCount) : null,
            b.registrationStatusSl
              ? `status: ${b.registrationStatusSl.toLowerCase()}`
              : null,
          ]
            .filter(Boolean)
            .join(" · ")

          return {
            id: `bldg-row-${b.stStavbe}-${String(idx)}`,
            kind: "table_row" as const,
            datasetKey: "GURS_KN_STAVBE" as DatasetKey,
            tableCells: [`Stavba št. ${b.stStavbe}`, details] as [
              string,
              string,
            ],
          }
        }),
      ]
      sections.push({
        id: "registered_buildings",
        titleSl: "Evidentirane stavbe",
        datasetKey: "GURS_KN_STAVBE",
        blocks: bldgTableBlocks,
      })
    }

    if (input.etnSales || input.etnRentals || input.renValuation) {
      const marketBlocks: PdfBlock[] = [
        {
          id: "land-etn-heading",
          kind: "heading",
          datasetKey: "GURS_ETN_SALES",
          keepWithNext: true,
          textLines: ["Tržni podatki (GURS ETN / GURS REN)"],
        },
      ]
      for (const band of [input.etnSales, input.etnRentals]) {
        if (!band) continue
        const label =
          band.pipeline === "sales" ? "Prodaje (ETN)" : "Najemi (ETN)"
        const valueText =
          !band.suppressed && band.medianEurM2 != null
            ? `Mediana ${fmtInt(band.medianEurM2)} €/m² (IQR ${fmtInt(band.p25EurM2 ?? 0)} – ${fmtInt(band.p75EurM2 ?? 0)} €/m², n = ${fmtInt(band.sampleCount)}, radij ${fmtInt(band.radiusUsedM ?? 0)} m)`
            : band.renFallback?.renValueEurM2 != null
              ? `${band.suppressionReasonSl ?? ""} GURS REN: ${fmtInt(band.renFallback.renValueEurM2)} €/m²`
              : safeStr(band.suppressionReasonSl, "Podatek ni na voljo")
        marketBlocks.push({
          id: `land-etn-${band.pipeline}`,
          kind: "table_row",
          datasetKey:
            band.pipeline === "sales" ? "GURS_ETN_SALES" : "GURS_ETN_RENTALS",
          tableCells: [label, valueText, band.badgeSl],
          claim: band.claim,
        })
      }
      if (input.renValuation) {
        marketBlocks.push({
          id: "land-ren-valuation",
          kind: "table_row",
          datasetKey: "GURS_REN",
          tableCells: [
            safeStr(
              input.renValuation.labelSl,
              "Posplošena vrednost (GURS REN)"
            ),
            `${fmtDecimal(input.renValuation.valueEurM2, 0)} €/m²${input.renValuation.modelDate ? ` (model ${input.renValuation.modelDate})` : ""}`,
            "Informativno",
          ],
        })
      }
      if (marketBlocks.length > 1) {
        sections.push({
          id: "market_etn_ren",
          titleSl: "ETN / REN tržni podatki",
          datasetKey: input.etnSales ? "GURS_ETN_SALES" : "GURS_REN",
          blocks: marketBlocks,
        })
      }
    }

    // ADR-01 two-row legalization (150. čl. GZ-1 vs 146.a čl. GZ-1C, zero 2006 copy)
    if (input.legalizationVerdict || input.twoRowLegalization?.applicable) {
      const legBlocks: PdfBlock[] = [
        {
          id: "leg-heading",
          kind: "heading",
          datasetKey: "GURS_KN_STAVBE",
          keepWithNext: true,
          textLines: [
            "Preverba gradbenega in uporabnega dovoljenja (150. čl. GZ-1 / 146.a čl. GZ-1C)",
          ],
        },
      ]
      if (input.legalizationVerdict) {
        const lv = input.legalizationVerdict
        if (lv.classLabelSl) {
          const classClean = safeStr(lv.classLabelSl)
            .replace(/^Razred\s+([A-D])rok\b/i, "Razred $1 — rok")
            .replace(/^([A-D])\s*rok\b/i, "Razred $1 — rok")
            .replace(/^([A-D])\s*·\s*rok\b/i, "Razred $1 — rok")
            .replace(/^([A-D])$/i, "Razred $1")
          const cutoffFormatted = fmtCutoffLabelSl(lv.cutoffLabelSl)
          const combined = [classClean, cutoffFormatted]
            .filter(Boolean)
            .join(
              cutoffFormatted?.toLowerCase().startsWith("rok") ? " — " : " · "
            )
            .replaceAll(/\bRazred\s+([A-D])rok\b/gi, "Razred $1 — rok")
            .replaceAll(/\bRazred\s+([A-D])\s+rok\b/gi, "Razred $1 — rok")
            .replaceAll(/\b([A-D])\s*rok\b/gi, "Razred $1 — rok")
          legBlocks.push({
            id: "leg-class",
            kind: "table_row",
            datasetKey: "GURS_KN_STAVBE",
            tableCells: ["Razred in presečni datum", combined],
          })
        }
        legBlocks.push(
          {
            id: "leg-150-verdict",
            kind: "table_row",
            datasetKey: "GURS_KN_STAVBE",
            tableCells: ["Domneva po 150. čl. GZ-1", safeStr(lv.verdict150Sl)],
          },
          {
            id: "leg-146a-verdict",
            kind: "table_row",
            datasetKey: "GURS_KN_STAVBE",
            tableCells: [
              "Legalizacija po 146.a čl. GZ-1C",
              safeStr(lv.verdict146aSl),
            ],
          },
          {
            id: "leg-boundary-status",
            kind: "table_row",
            datasetKey: "GURS_KN_PARCELE",
            tableCells: [
              "Status meje v katastru nepremičnin",
              safeStr(lv.boundaryStatusSl),
            ],
          }
        )
        if (lv.multiUnitNoteSl) {
          legBlocks.push({
            id: "leg-multi-unit-note",
            kind: "paragraph",
            datasetKey: "GURS_KN_STAVBE",
            textLines: [lv.multiUnitNoteSl],
          })
        }
      } else if (input.twoRowLegalization?.applicable) {
        for (const row of input.twoRowLegalization.rows) {
          legBlocks.push({
            id: `leg-${row.regimeCode}`,
            kind: "table_row" as const,
            datasetKey: "GURS_KN_STAVBE" as DatasetKey,
            tableCells: [row.titleSl, row.conditionSl] as [string, string],
            claim: input.twoRowLegalization.claim,
          })
        }
      }

      sections.push({
        id: "building_permit_comparison",
        titleSl: "Status dovoljenj po GZ-1 / GZ-1C",
        datasetKey: "GURS_KN_STAVBE",
        blocks: legBlocks,
      })
    }
  }

  // 3. Unified Protection Regimes & Mnenjedajalci (ADR-03 + Appendix A rule)
  const inlineLimit = 3
  const inlineRegimes = input.regimes.slice(0, inlineLimit)
  const appendixRegimes = input.regimes.slice(inlineLimit)

  const regimeBlocks: PdfBlock[] = [
    {
      id: "regimes-heading",
      kind: "heading",
      datasetKey: "ZVKD_EVRD_RNPD",
      keepWithNext: true,
      textLines: ["Varstveni režimi in mnenjedajalci (enoten vir)"],
    },
  ]

  const hasNaturalHazards =
    (input.drsvHazards?.length ?? 0) > 0 ||
    (input.hazardCrossChecks?.length ?? 0) > 0
  if (inlineRegimes.length === 0) {
    regimeBlocks.push({
      id: "regimes-none",
      kind: "paragraph",
      datasetKey: "ZVKD_EVRD_RNPD",
      textLines: [
        hasNaturalHazards
          ? "Na obravnavani lokaciji ni zaznanih pravnih varstvenih režimov. Zaznane naravne nevarnosti so prikazane spodaj ločeno."
          : "Na obravnavani lokaciji ni zaznanih varstvenih režimov.",
      ],
    })
  } else {
    const seenInlineRegimeKeys = new Set<string>()
    for (const r of inlineRegimes) {
      const esdPart = r.esdId ? ` (EŠD ${r.esdId})` : ""
      const tierLabel = r.tier
        ? (TIER_LABEL_SL[r.tier] ?? r.tier.replaceAll("_", " "))
        : null
      const tierPart = tierLabel ? ` · ${tierLabel}` : ""
      const sevLabel = SEVERITY_LABEL_SL[r.severity] ?? r.severity
      const dedupeKey = `${r.source}|${r.tier ?? ""}|${safeStr(r.nameSl).toLowerCase().trim()}|${r.esdId ?? ""}`
      if (seenInlineRegimeKeys.has(dedupeKey)) continue
      seenInlineRegimeKeys.add(dedupeKey)
      regimeBlocks.push({
        id: `regime-inline-${r.id}`,
        kind: "table_row",
        datasetKey: "ZVKD_EVRD_RNPD",
        tableCells: [
          `${r.source}${tierPart}`,
          `${safeStr(r.nameSl)}${esdPart}`,
          sevLabel,
        ],
      })
    }
    if (appendixRegimes.length > 0) {
      regimeBlocks.push({
        id: "regimes-appendix-ref",
        kind: "paragraph",
        datasetKey: "ZVKD_EVRD_RNPD",
        isBold: true,
        textLines: [`Še ${appendixRegimes.length} režimov — glejte Prilogo A.`],
      })
    }
  }

  if (input.drsvHazards && input.drsvHazards.length > 0) {
    const seenHazardKeys = new Set<string>()
    let drsvRenderedCount = 0
    for (const [i, hz] of input.drsvHazards.entries()) {
      if (drsvRenderedCount >= 8) break
      const stats: string[] = []
      if (
        typeof hz.intersectAreaM2 === "number" &&
        Number.isFinite(hz.intersectAreaM2) &&
        hz.intersectAreaM2 > 0
      ) {
        stats.push(fmtAreaM2(hz.intersectAreaM2))
      }
      if (
        typeof hz.intersectSharePct === "number" &&
        Number.isFinite(hz.intersectSharePct) &&
        hz.intersectSharePct > 0
      ) {
        stats.push(`${fmtDecimal(hz.intersectSharePct, 0)} %`)
      }
      if (
        typeof hz.nearestDistanceM === "number" &&
        Number.isFinite(hz.nearestDistanceM) &&
        hz.nearestDistanceM > 0
      ) {
        stats.push(`odmik ${fmtDecimal(hz.nearestDistanceM, 1)} m`)
      }
      const detail = [safeStr(hz.detailSl), stats.join(", ")]
        .filter(Boolean)
        .join(" · ")
      const normLabel = safeStr(hz.labelSl)
        .toLowerCase()
        .replaceAll(/\s+/g, " ")
        .trim()
      const normDetail = safeStr(hz.detailSl)
        .toLowerCase()
        .replaceAll(/\s+/g, " ")
        .trim()
      const isVvoOrQ500 =
        /\bvvo\b/i.test(normLabel) ||
        /\bq500\b/i.test(normLabel) ||
        /\bredke poplave\b/i.test(normLabel)
      const baseDomain = hz.domain ? hz.domain.toLowerCase().trim() : ""
      const drsvSemanticKey = isVvoOrQ500
        ? /\bvvo\b/i.test(normLabel)
          ? `drsv:vvo:${normDetail.slice(0, 40)}`
          : `drsv:q500`
        : `${baseDomain}|${normLabel}|${normDetail}`
      if (seenHazardKeys.has(drsvSemanticKey)) {
        continue
      }
      seenHazardKeys.add(drsvSemanticKey)
      drsvRenderedCount += 1
      const sevLabel =
        hz.severityRank >= 3
          ? "Visoka"
          : hz.severityRank >= 2
            ? "Srednja"
            : hz.severityRank === 1
              ? "Opozorilo"
              : "Ni zaznano"
      const isLandslide =
        hz.domain === "landslide" ||
        safeStr(hz.labelSl).toLowerCase().includes("plazovit")
      const rowLabel = isLandslide
        ? "Plazovitost (GeoZS / DRSV)"
        : safeStr(hz.labelSl)
      let rowDetail = detail || "Podatek iz uradne evidence DRSV"
      if (isLandslide && hz.detailSl) {
        const cleanDetail = safeStr(hz.detailSl)
        const cleanLabel = safeStr(hz.labelSl)
        if (cleanDetail.toLowerCase() === cleanLabel.toLowerCase()) {
          const stripped = cleanLabel
            .replace(/^opozorilna karta plazovitosti\s*[-–—:]\s*/i, "")
            .replace(/\s*\(GeoZS\s*\/?\s*DRSV\)\s*$/i, "")
            .trim()
          const desc = stripped ? `Opozorilna karta — ${stripped}` : cleanDetail
          rowDetail = [desc, stats.join(", ")].filter(Boolean).join(" · ")
        }
      }
      regimeBlocks.push({
        id: `regime-drsv-hz-${String(i)}`,
        kind: "table_row",
        datasetKey: "DRSV_POPLAVE_VODE",
        tableCells: [rowLabel, rowDetail, sevLabel],
      })
    }
  }

  if (input.seismicZone) {
    regimeBlocks.push({
      id: "regime-seismic-ec8",
      kind: "table_row",
      datasetKey: "ARSO_POTRES_NARAVA",
      tableCells: [
        "Potresna nevarnost (Eurocode 8 · ARSO/ESHM20)",
        `ag = ${fmtDecimal(input.seismicZone.pgaG, 3)} g · ${safeStr(input.seismicZone.labelSl)}`,
      ],
    })
  }

  for (const [i, chk] of (input.hazardCrossChecks ?? []).entries()) {
    regimeBlocks.push({
      id: `regime-crosscheck-${String(i)}`,
      kind: "table_row",
      datasetKey: "DRSV_POPLAVE_VODE",
      tableCells: [
        `STAVBE × DRSV / eVRD (${chk.buildingLabelSl})`,
        safeStr(chk.summarySl),
      ],
    })
  }

  for (const [i, flag] of (input.knockoutFlags ?? []).entries()) {
    regimeBlocks.push({
      id: `regime-knockout-${String(i)}`,
      kind: "table_row",
      datasetKey: "DRSV_POPLAVE_VODE",
      tableCells: [
        flag.severity === "blocking" ? "Ovira (visoka)" : "Opozorilo",
        `${safeStr(flag.labelSl)} (${flag.source})`,
      ],
    })
  }

  for (const m of input.mnenjedajalci) {
    regimeBlocks.push({
      id: `mnenje-${m.authorityCode}`,
      kind: "table_row",
      datasetKey: "ZVKD_EVRD_RNPD",
      tableCells: [m.authorityNameSl, safeStr(m.reasonSl)],
    })
  }

  sections.push({
    id: "protection_regimes_unified",
    titleSl: "Varstveni režimi in mnenjedajalci",
    datasetKey: "ZVKD_EVRD_RNPD",
    blocks: regimeBlocks,
  })

  const formatProvSidecar = (p: {
    sourceRegister: string
    datumStanja: string
    pipelineRunId: string | null
  }): string => {
    const isMissing = !p.datumStanja || p.datumStanja === PROVENANCE_MISSING
    const dateLabel = isMissing
      ? PROVENANCE_MISSING
      : fmtDateSlPravopis(p.datumStanja)
    const runPart = p.pipelineRunId ? `, run ${p.pipelineRunId}` : ""

    return `${p.sourceRegister} (stanje ${dateLabel}${runPart})`
  }

  const resolveJ3aProvenance = (
    p: {
      sourceRegister: string
      datumStanja: string
      pipelineRunId: string | null
    },
    datasetKey: string
  ) => {
    const hasSidecarDate =
      typeof p.datumStanja === "string" &&
      p.datumStanja.trim().length > 0 &&
      p.datumStanja !== PROVENANCE_MISSING
    if (hasSidecarDate) return p

    const fallback = (
      input.provenance as Record<
        string,
        | undefined
        | {
            as_of?: string
            source?: string
            datum_stanja?: string
            source_register?: string
            pipeline_run_id?: string | null
          }
      >
    )[datasetKey]
    if (!fallback) return p

    const fallbackDate =
      (typeof fallback.datum_stanja === "string" &&
        fallback.datum_stanja.trim()) ||
      fallback.as_of
    const hasFallbackDate =
      typeof fallbackDate === "string" &&
      fallbackDate.trim().length > 0 &&
      fallbackDate !== PROVENANCE_MISSING
    if (!hasFallbackDate) return p

    return {
      sourceRegister:
        p.sourceRegister ||
        fallback.source_register ||
        fallback.source ||
        datasetKey,
      datumStanja: fallbackDate,
      pipelineRunId: p.pipelineRunId ?? fallback.pipeline_run_id ?? null,
    }
  }

  // 3a. J3A Factual Register Statements (KN 155 / KN 156 / KN 124)
  if (input.j3a) {
    const j3aCount =
      input.j3a.consentZones.length +
      input.j3a.regimeZones.length +
      input.j3a.bonitete.length

    if (j3aCount > 0) {
      const kn155Prov = resolveJ3aProvenance(
        input.j3a.provenance.kn155,
        "GURS_KN_155"
      )
      const kn156Prov = resolveJ3aProvenance(
        input.j3a.provenance.kn156,
        "GURS_KN_156"
      )
      const kn124Prov = resolveJ3aProvenance(
        input.j3a.provenance.kn124,
        "GURS_KN_124"
      )
      const j3aBlocks: PdfBlock[] = [
        {
          id: "j3a-heading",
          kind: "heading",
          datasetKey: "GURS_KN_PARCELE",
          keepWithNext: true,
          textLines: ["Dejanski vnosi evidenc KN 155, KN 156 in KN 124"],
        },
        ...input.j3a.consentZones.map((zone) => ({
          id: `j3a-kn155-${zone.eidOmejit}`,
          kind: "table_row" as const,
          datasetKey: "GURS_KN_PARCELE" as DatasetKey,
          tableCells: [
            "KN 155 (omejitev / soglasje)",
            safeStr(zone.statementSl),
            formatProvSidecar(kn155Prov),
          ] as [string, string, string],
        })),
        ...input.j3a.regimeZones.map((zone) => ({
          id: `j3a-kn156-${zone.posebniReId}`,
          kind: "table_row" as const,
          datasetKey: "GURS_KN_PARCELE" as DatasetKey,
          tableCells: [
            "KN 156 (posebni režim)",
            safeStr(zone.statementSl),
            formatProvSidecar(kn156Prov),
          ] as [string, string, string],
        })),
        ...input.j3a.bonitete.map((item) => ({
          id: `j3a-kn124-${item.eidBonite}`,
          kind: "table_row" as const,
          datasetKey: "GURS_KN_PARCELE" as DatasetKey,
          tableCells: [
            "KN 124 (boniteta zemljišča)",
            safeStr(item.statementSl),
            formatProvSidecar(kn124Prov),
          ] as [string, string, string],
        })),
        {
          id: "j3a-provenance-note",
          kind: "paragraph",
          datasetKey: "GURS_KN_PARCELE",
          fontSize: 8.5,
          textLines: [
            `Viri: ${formatProvSidecar(kn155Prov)} · ${formatProvSidecar(kn156Prov)} · ${formatProvSidecar(kn124Prov)}. Prikaz navaja izključno dejansko stanje evidenc GURS in ne predstavlja pravnega mnenja.`,
          ],
        },
      ]

      sections.push({
        id: "j3a_register_facts",
        titleSl: "Dejanski vnosi evidenc KN 155/156/124",
        datasetKey: "GURS_KN_PARCELE",
        blocks: j3aBlocks,
      })
    }
  }

  // 3a-bis. J2 Mass Valuation Register (EV 361 + EMV 128, ref. date 1. 1. 2025)
  if (input.j2) {
    const hasEv = input.j2.ev.matchMethod !== "none"
    const hasEmv = input.j2.emvZones.length > 0

    if (hasEv || hasEmv) {
      const j2Blocks: PdfBlock[] = [
        {
          id: "j2-heading",
          kind: "heading",
          datasetKey: "GURS_REN",
          keepWithNext: true,
          textLines: [
            "Množično vrednotenje GURS (EV 361 in EMV 128 · ref. datum 1. 1. 2025)",
          ],
        },
      ]

      if (hasEv) {
        const ev = input.j2.ev
        const isMerged = (input.joinedParcels?.length ?? 0) > 1
        const scopeLabel =
          ev.subjectType === "parcel"
            ? "samo zemljišče / parcela (brez stavb in delov stavb)"
            : "del stavbe"
        const parcelIdentity =
          ev.parcelNo || ev.eid
            ? `${isMerged ? "Povezana parcela" : "Parcela"}: ${ev.parcelNo ? safeStr(ev.parcelNo) : "—"}${ev.eid ? ` (EID ${safeStr(ev.eid)})` : ""}`
            : null
        const evDetails = [
          ev.generalizedValueEur !== null
            ? `Posplošena vrednost: ${fmtEurInt(ev.generalizedValueEur)}`
            : "Posplošena vrednost: ni podatka",
          `Obseg: ${scopeLabel}`,
          parcelIdentity,
          ev.modelCode ? `Model: ${safeStr(ev.modelCode)}` : null,
          ev.valueLevel ? `Raven: ${safeStr(ev.valueLevel)}` : null,
          `Povezava: ${
            ev.matchMethod === "eid"
              ? "neposredno ujemanje po EID"
              : ev.matchMethod === "ko_parcel_no"
                ? "ujemanje po k. o. in št. parcele"
                : safeStr(ev.matchMethod)
          }`,
          `Ref. datum: ${fmtDateSlPravopis(ev.refDate || "2025-01-01")}`,
        ]
          .filter(Boolean)
          .join(" · ")

        j2Blocks.push({
          id: "j2-ev-361-row",
          kind: "table_row",
          datasetKey: "GURS_REN",
          tableCells: [
            "Evidenca vrednotenja (EV 361 · parcela)",
            evDetails,
            formatProvSidecar(ev.provenance),
          ],
        })
      }

      if (input.j2.evBuildings && input.j2.evBuildings.length > 0) {
        for (const b of input.j2.evBuildings.slice(0, 5)) {
          const bldgDetails = [
            b.generalizedValueEur !== null
              ? `Posplošena vrednost: ${fmtEurInt(b.generalizedValueEur)}`
              : "Posplošena vrednost: ni podatka",
            `Deli stavbe: ${String(b.unitsCount)}`,
            b.yearBuilt ? `Leto izgradnje: ${String(b.yearBuilt)}` : null,
            "Prikazano ločeno od zemljišča / parcele (brez seštevanja)",
            `Ref. datum: ${fmtDateSlPravopis(b.refDate || "2025-01-01")}`,
          ]
            .filter(Boolean)
            .join(" · ")
          j2Blocks.push({
            id: `j2-ev-bldg-${b.stavbaEid}`,
            kind: "table_row",
            datasetKey: "GURS_REN",
            tableCells: [
              `Stavba št. ${b.buildingNumber ?? b.stavbaEid} (EV 361)`,
              bldgDetails,
              formatProvSidecar(b.provenance),
            ],
          })
        }
      }

      if (hasEmv) {
        const zoneSummary = input.j2.emvZones
          .map(
            (z) =>
              `${safeStr(z.modelCode)}: raven ${String(z.valueLevel)} (${safeStr(z.zoneName)})`
          )
          .join(" · ")
        j2Blocks.push({
          id: "j2-emv-128-row",
          kind: "table_row",
          datasetKey: "GURS_REN",
          tableCells: [
            "Vrednostne cone (EMV 128)",
            zoneSummary,
            formatProvSidecar(input.j2.provenance),
          ],
        })
      }

      j2Blocks.push({
        id: "j2-zmvn1-disclaimer",
        kind: "callout",
        datasetKey: "GURS_REN",
        calloutTitle: "Omejitev ZMVN-1 (množično vrednotenje)",
        calloutBody:
          "Posplošena vrednost in vrednostne cone (EMV) predstavljajo statistični podatek GURS po ZMVN-1 na referenčni datum 1. 1. 2025 in ne pomenijo tržne cene ali cenitve nepremičnine.",
      })

      sections.push({
        id: "j2_ev_emv_register",
        titleSl: "Množično vrednotenje (EV 361 / EMV 128)",
        datasetKey: "GURS_REN",
        blocks: j2Blocks,
      })
    }
  }

  // 3b. S54.1 Statutory Pre-Emption Rights (Zakonita predkupna pravica)
  if (input.preemption) {
    const preBlocks: PdfBlock[] = [
      {
        id: "preemption-heading",
        kind: "heading",
        datasetKey: "MNVP_OPN_NRP",
        keepWithNext: true,
        textLines: ["Zakonita predkupna pravica (preverba pred prodajo)"],
      },
    ]

    if (input.preemption.hits.length === 0) {
      preBlocks.push({
        id: "preemption-none",
        kind: "paragraph",
        datasetKey: "MNVP_OPN_NRP",
        textLines: [
          "Na podlagi razpoložljivih podatkov ni zaznanih posebnih sektorskih predkupnih pravic.",
        ],
      })
    } else {
      for (const hit of input.preemption.hits) {
        const statusText = hit.applies
          ? hit.summarySl
          : `Izvzeto: ${hit.exemptedReasonSl ?? hit.summarySl}`
        preBlocks.push({
          id: `preemption-${hit.holderCode}`,
          kind: "table_row",
          datasetKey: "MNVP_OPN_NRP",
          tableCells: [`${hit.holderLabelSl} (${hit.statuteRef})`, statusText],
          claim: input.preemption.claim,
        })
      }
    }

    preBlocks.push({
      id: "preemption-advisory",
      kind: "callout",
      datasetKey: "MNVP_OPN_NRP",
      calloutTitle: "Opozorilo pred sklenitvijo pogodbe",
      calloutBody: input.preemption.advisoryNoteSl,
      claim: input.preemption.claim,
    })

    sections.push({
      id: "statutory_preemption_rights",
      titleSl: "Zakonita predkupna pravica",
      datasetKey: "MNVP_OPN_NRP",
      blocks: preBlocks,
    })
  }

  // 3c. S55 4 Final Data Perks (EIz, ZCes-2, PVGIS v5.3, ARSO Noise)
  if (input.s55Perks) {
    const perksBlocks: PdfBlock[] = [
      {
        id: "s55-perks-heading",
        kind: "heading",
        datasetKey: "GURS_KN_PARCELE",
        keepWithNext: true,
        textLines: ["Dodatne prostorske, energetske in okoljske evidence"],
      },
    ]
    const syncFootnoteLabels: string[] = []
    const isSyncPlaceholder = (txt: string | null | undefined): boolean =>
      Boolean(txt && txt.toLowerCase().includes("v sinhronizaciji"))

    if (input.s55Perks.eiz) {
      if (isSyncPlaceholder(input.s55Perks.eiz.summarySl)) {
        syncFootnoteLabels.push("MOPE EIz")
      } else {
        perksBlocks.push({
          id: "s55-perk-eiz",
          kind: "table_row",
          datasetKey: "GURS_KN_STAVBE",
          tableCells: [
            "Energetska izkaznica (MOPE EIz)",
            safeStr(input.s55Perks.eiz.summarySl),
          ],
        })
      }
    }

    if (input.s55Perks.zces2) {
      perksBlocks.push({
        id: "s55-perk-zces2",
        kind: "table_row",
        datasetKey: "MNVP_OPN_NRP",
        tableCells: [
          "Varovalni pas državnih cest (ZCes-2)",
          safeStr(input.s55Perks.zces2.summarySl),
          input.s55Perks.zces2.operatorSl ?? undefined,
        ],
      })
    }

    if (input.s55Perks.pvgis) {
      const pv = input.s55Perks.pvgis
      perksBlocks.push({
        id: "s55-perk-pvgis",
        kind: "table_row",
        datasetKey: "GURS_DMR",
        tableCells: [
          "Sončno obsevanje (EU JRC PVGIS v5.3)",
          `${fmtDecimal(pv.annualKwhPerKwp, 0)} kWh/kWp letno${pv.optimalSlopeDeg != null ? ` (optimalni naklon ${String(Math.round(pv.optimalSlopeDeg))}°)` : ""}${pv.horizonUsed ? " · upoštevano senčenje reliefa" : ""}`,
        ],
      })
    }

    if (
      input.s55Perks.arsoNoise &&
      !isSyncPlaceholder(input.s55Perks.arsoNoise.summarySl)
    ) {
      perksBlocks.push({
        id: "s55-perk-arso-noise",
        kind: "table_row",
        datasetKey: "ARSO_POTRES_NARAVA",
        tableCells: [
          "Strateška karta hrupa (ARSO L_den / L_night)",
          input.s55Perks.arsoNoise.inCoverage
            ? safeStr(input.s55Perks.arsoNoise.summarySl)
            : safeStr(
                input.s55Perks.arsoNoise.summarySl,
                "Izven kartiranega območja strateških kart hrupa ARSO"
              ),
        ],
      })
    }

    if (syncFootnoteLabels.length > 0) {
      perksBlocks.push({
        id: "s55-sync-footnote",
        kind: "paragraph",
        datasetKey: "GURS_KN_PARCELE",
        fontSize: 8.5,
        textLines: [
          `Opomba: podatkovne zbirke v sinhronizaciji (${syncFootnoteLabels.join(", ")}).`,
        ],
      })
    }

    if (perksBlocks.length > 1) {
      sections.push({
        id: "s55_environmental_and_energy_perks",
        titleSl: "Energetika, ceste, sonce in hrup",
        datasetKey: "GURS_KN_PARCELE",
        blocks: perksBlocks,
      })
    }
  }

  // 3c-bis. Composite Indices (0-100) matching /analiza
  if (input.compositeIndices && input.compositeIndices.length > 0) {
    const idxBlocks: PdfBlock[] = [
      {
        id: "composite-indices-heading",
        kind: "heading",
        datasetKey: "GURS_KN_PARCELE",
        keepWithNext: true,
        textLines: ["Kompozitni indeksi (0–100)"],
      },
    ]
    for (const idx of input.compositeIndices) {
      idxBlocks.push({
        id: `idx-summary-${idx.key}`,
        kind: "table_row",
        datasetKey: "GURS_KN_PARCELE",
        isBold: true,
        tableCells: [
          idx.titleSl,
          `${String(Math.round(idx.score))} / 100 (pokritost ${String(Math.round(idx.coveragePct))} %)`,
        ],
      })
      for (const [j, inp] of idx.inputs
        .filter(
          (i) =>
            i.available ||
            i.labelSl.toLowerCase().includes("dostopnost javnih storitev")
        )
        .entries()) {
        const rawFormatted = inp.available
          ? safeStr(translateRadonSl(inp.rawValue))
          : "ni podatka"
        const labelLower = inp.labelSl.toLowerCase()
        const isUtilityDist =
          inp.available &&
          (labelLower.includes("vodovod") ||
            labelLower.includes("kanalizacij") ||
            labelLower.includes("elektrik") ||
            labelLower.includes("cestni dostop") ||
            labelLower.includes("plin") ||
            labelLower.includes("opti")) &&
          /\d+(?:[.,]\d+)?\s*m\b/i.test(rawFormatted) &&
          !rawFormatted.toLowerCase().includes("od meje")
        const rawWithContext = isUtilityDist
          ? `${rawFormatted} od meje parcele (ZKGJI)`
          : rawFormatted
        const cleanLabel = inp.labelSl.replace(/^[•·\s]+/, "").trim()
        idxBlocks.push({
          id: `idx-${idx.key}-inp-${String(j)}`,
          kind: "table_row",
          datasetKey: "GURS_KN_PARCELE",
          tableCells: [
            cleanLabel,
            `${rawWithContext} (${fmtDecimal(inp.earnedPts, 1)}/${String(inp.weightPts)})`,
          ],
        })
      }
    }
    sections.push({
      id: "composite_indices",
      titleSl: "Kompozitni indeksi (0–100)",
      datasetKey: "GURS_KN_PARCELE",
      blocks: idxBlocks,
    })
  }

  // 3c-ter. Recommended next steps matching /analiza
  if (input.recommendedNextSteps && input.recommendedNextSteps.length > 0) {
    const stepBlocks: PdfBlock[] = [
      {
        id: "next-steps-heading",
        kind: "heading",
        datasetKey: "GURS_KN_PARCELE",
        keepWithNext: true,
        textLines: ["Priporočeni naslednji koraki"],
      },
      ...input.recommendedNextSteps.map((ns, i) => ({
        id: `next-step-${String(i)}`,
        kind: "paragraph" as const,
        datasetKey: "GURS_KN_PARCELE" as DatasetKey,
        textLines: [
          `${String(i + 1)}. ${safeStr(ns.step)}${ns.legalBasis ? ` (${safeStr(ns.legalBasis)})` : ""}`,
        ],
      })),
    ]
    sections.push({
      id: "recommended_next_steps",
      titleSl: "Priporočeni naslednji koraki",
      datasetKey: "GURS_KN_PARCELE",
      blocks: stepBlocks,
    })
  }

  // 3d. S70 Deep OPN / EUP decree articles (39,90 € bundle_deep_opn)
  if (input.deepOpn && input.deepOpn.articles.length > 0) {
    const opn = input.deepOpn
    const nonSubstantiveTerms = [
      "družbeni plan",
      "prehodne in končne",
      "končne določbe",
      "prenehanje veljavnosti",
      "vpogled v odlok",
      "vpogled v ta odlok",
      "hramba odloka",
      "kraj vpogleda",
      "začne veljati",
      "oglaševanj",
      "reklamn",
      "plakatn",
      "nagrobn",
      "pokopališč",
      "jeprca-stanežiče-brod",
      "jeprca - stanežiče - brod",
      "s tem odlokom prenehajo veljati",
    ]

    const filteredArticles = opn.articles
      .filter((art) => {
        const numMatch = /(\d{1,3})/.exec(art.articleNo ?? "")
        const articleNum = numMatch ? Number(numMatch[1]) : null
        if (articleNum !== null && articleNum >= 100 && articleNum <= 115) {
          return false
        }

        const combined = `${art.titleSl}\n${art.verbatimText}`.toLowerCase()

        return nonSubstantiveTerms.every((term) => !combined.includes(term))
      })
      .slice(0, 8)

    if (filteredArticles.length > 0) {
      const opnBlocks: PdfBlock[] = [
        {
          id: "deep-opn-heading",
          kind: "heading",
          datasetKey: "MNVP_OPN_NRP",
          keepWithNext: true,
          textLines: ["Podrobni prostorski izvedbeni pogoji (OPN / EUP)"],
        },
      ]

      if (opn.eupCode || opn.opnActRef) {
        opnBlocks.push({
          id: "deep-opn-meta",
          kind: "table_row",
          datasetKey: "MNVP_OPN_NRP",
          tableCells: [
            "Enota urejanja prostora (EUP)",
            [
              opn.eupCode
                ? `${opn.eupCode}${opn.eupName ? ` (${opn.eupName})` : ""}`
                : null,
              opn.opnActRef ?? opn.uradniListRef ?? null,
            ]
              .filter(Boolean)
              .join(" · "),
          ],
        })
      }

      if (
        typeof opn.coveredParcelCount === "number" &&
        typeof opn.totalParcelCount === "number" &&
        opn.totalParcelCount > 0 &&
        opn.coveredParcelCount < opn.totalParcelCount
      ) {
        const disclosure = formatDeepOpnPartialDisclosureSl({
          coveredCount: opn.coveredParcelCount,
          totalCount: opn.totalParcelCount,
          coveredAreaShare: opn.coveredAreaShare,
          uncoveredParcelNumbers: opn.uncoveredParcelNumbers,
        })
        opnBlocks.push({
          id: "deep-opn-partial-coverage",
          kind: "callout",
          datasetKey: "MNVP_OPN_NRP",
          calloutTitle: `Delna pokritost OPN/EUP: ${String(opn.coveredParcelCount)}/${String(opn.totalParcelCount)} parcel`,
          calloutBody: disclosure,
        })
      }

      for (const [i, filteredArticle] of filteredArticles.entries()) {
        const art = filteredArticle!
        const label = formatOpnArticleHeading(art)
        const bodyTrunc = cleanOpnArticleBody(art.verbatimText, 900)
        opnBlocks.push({
          id: `deep-opn-art-${String(i)}`,
          kind: "callout",
          datasetKey: "MNVP_OPN_NRP",
          calloutTitle: safeStr(label, `Člen OPN ${String(i + 1)}`),
          calloutBody: `${safeStr(bodyTrunc)}${art.citationLocator ? ` [Vir: ${art.citationLocator}]` : ""}`,
        })
      }

      sections.push({
        id: "deep_opn_eup_articles",
        titleSl: "Podrobni OPN / EUP pogoji",
        datasetKey: "MNVP_OPN_NRP",
        blocks: opnBlocks,
      })
    }
  }

  // 4. Dataset Provenance & Freshness Guard table (ADR-08)
  const provBlocks: PdfBlock[] = [
    {
      id: "prov-heading",
      kind: "heading",
      datasetKey: "GURS_KN_PARCELE",
      keepWithNext: true,
      textLines: ["Viri in osveževanje podatkov"],
    },
    {
      id: "prov-table-header",
      kind: "table_row",
      datasetKey: "GURS_KN_PARCELE",
      isBold: true,
      keepWithNext: true,
      tableCells: ["Vir podatkov", "Zbirka / Stanje", "Zanesljivost"],
    },
  ]

  const firstRealDate = (
    ...candidates: (string | null | undefined)[]
  ): string | null => {
    for (const c of candidates) {
      if (!c) continue
      const trimmed = c.trim()
      if (trimmed && trimmed !== PROVENANCE_MISSING) return trimmed
    }

    return null
  }

  for (const [key, entry] of Object.entries(input.provenance)) {
    if (!entry) continue
    const ext = entry as unknown as Record<string, unknown>
    const rawDatum =
      typeof ext.datum_stanja === "string" && ext.datum_stanja.trim().length > 0
        ? ext.datum_stanja
        : entry.as_of
    const upperKey = key.toUpperCase()
    const provAny = input.provenance as unknown as Record<
      string,
      undefined | { as_of?: string; datum_stanja?: string }
    >
    const fallbackDatum =
      upperKey === "GURS_REN" || upperKey === "GURS_EV_361"
        ? firstRealDate(
            input.j2?.ev?.provenance?.datumStanja,
            input.j2?.provenance?.datumStanja,
            provAny.GURS_EV_361?.datum_stanja,
            provAny.GURS_EV_361?.as_of,
            provAny.GURS_EMV_128?.datum_stanja,
            provAny.GURS_EMV_128?.as_of,
            input.j2?.ev?.refDate,
            input.renValuation?.modelDate
          )
        : upperKey === "GURS_EMV_128"
          ? firstRealDate(
              input.j2?.provenance?.datumStanja,
              provAny.GURS_REN?.datum_stanja,
              provAny.GURS_REN?.as_of
            )
          : upperKey === "GURS_KN_155"
            ? firstRealDate(input.j3a?.provenance?.kn155?.datumStanja)
            : upperKey === "GURS_KN_156"
              ? firstRealDate(input.j3a?.provenance?.kn156?.datumStanja)
              : upperKey === "GURS_KN_124"
                ? firstRealDate(input.j3a?.provenance?.kn124?.datumStanja)
                : [
                      "GURS_KN_STAVBE",
                      "GURS_KN_DELI_STAVB",
                      "GURS_KN_PROSTORI",
                    ].includes(upperKey)
                  ? firstRealDate(
                      provAny.GURS_KN_PARCELE?.datum_stanja,
                      provAny.GURS_KN_PARCELE?.as_of
                    )
                  : null
    const datumRaw =
      firstRealDate(rawDatum, fallbackDatum) ?? PROVENANCE_MISSING
    const rawSourceReg =
      typeof ext.source_register === "string" &&
      ext.source_register.trim().length > 0
        ? ext.source_register
        : entry.source
    const sourceReg =
      rawSourceReg.trim().toUpperCase() === "GURS REN"
        ? "EV 361 / EMV 128"
        : rawSourceReg
    const runId =
      typeof ext.pipeline_run_id === "string" &&
      ext.pipeline_run_id.trim().length > 0
        ? ext.pipeline_run_id.trim()
        : null
    const isMissing = !datumRaw || datumRaw === PROVENANCE_MISSING
    const staleTag =
      entry.is_stale && !isMissing ? ` · ${STALE_DATASET_NOTICE_SL}` : ""
    const shortRunId =
      runId &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        runId
      )
        ? runId.slice(0, 8)
        : runId
    const runTag = shortRunId ? ` · run ${shortRunId}` : ""
    const datasetLabel =
      DATASET_LABEL_SL[key] ??
      DATASET_LABEL_SL[key.toUpperCase()] ??
      key.replaceAll("_", " ")
    const effectiveConfidence =
      !isMissing && entry.confidence === "low"
        ? entry.is_stale
          ? "medium"
          : "high"
        : entry.confidence
    const confLabel =
      CONFIDENCE_LABEL_SL[effectiveConfidence] ?? effectiveConfidence
    provBlocks.push({
      id: `prov-${key}`,
      kind: "table_row",
      datasetKey: key as DatasetKey,
      tableCells: [
        datasetLabel,
        `${sourceReg} (stanje ${isMissing ? PROVENANCE_MISSING : fmtDateSlPravopis(datumRaw)}${staleTag}${runTag})`,
        confLabel,
      ],
    })
  }

  sections.push({
    id: "dataset_provenance",
    titleSl: "Viri in osveževanje podatkov",
    datasetKey: "GURS_KN_PARCELE",
    blocks: provBlocks,
  })

  return { sections, appendixRegimes }
}
