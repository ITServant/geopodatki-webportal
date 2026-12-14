import {
  STALE_DATASET_NOTICE_SL,
  USER_BUNDLE_SCOPE_BANNER_SL,
  parseSubjectKey,
  type DatasetKey,
  type ProtectionRegimeRecord,
} from "@itservant/mod-cadastre"

import type { PdfBlock, PdfSection, ReportV4Input } from "./types"

function fmtDecimal(val: number, decimals = 1): string {
  return val.toFixed(decimals).replace(".", ",")
}

function safeStr(
  val: string | null | undefined,
  fallback = "Podatek ni na voljo"
): string {
  if (!val) return fallback
  const trimmed = val.trim()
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
        textLines: [
          "Podatki o stanovanju in prostorih (DELI_STAVB / PROSTORI)",
        ],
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
            ? `${fmtDecimal(unit.officialUsableAreaM2, 1)} m²`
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
            `${fmtDecimal(unit.officialNetAreaM2, 1)} m²`,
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
              room.areaM2 != null ? `${fmtDecimal(room.areaM2, 1)} m²` : "—",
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
          ? `Mediana ${band.medianEurM2} €/m² (IQR ${band.p25EurM2}–${band.p75EurM2} €/m², n = ${band.sampleCount}, radij ${band.radiusUsedM} m)`
          : band.renFallback?.renValueEurM2 != null
            ? `${band.suppressionReasonSl ?? ""} GURS REN: ${band.renFallback.renValueEurM2} €/m²`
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
  } else {
    // Land / House / Agricultural / Commercial sections
    const landBlocks: PdfBlock[] = [
      {
        id: "land-heading",
        kind: "heading",
        datasetKey: "MNVP_OPN_NRP",
        keepWithNext: true,
        textLines: ["Zazidljivost, NRP izrez in odmiki priključkov"],
      },
      {
        id: "land-area-row",
        kind: "table_row",
        datasetKey: "GURS_KN_PARCELE",
        tableCells: [
          "Površina predmeta / zazidljivi del NRP",
          `${input.parcelAreaM2 != null ? `${fmtDecimal(input.parcelAreaM2, 1)} m²` : "—"} / ${input.buildableAreaM2 != null ? `${fmtDecimal(input.buildableAreaM2, 1)} m²` : "—"}`,
        ],
      },
      {
        id: "land-rects-row",
        kind: "table_row",
        datasetKey: "MNVP_OPN_NRP",
        tableCells: [
          "Včrtani pravokotnik (celoten / prost)",
          `${input.buildableRectAreaM2 != null ? `${fmtDecimal(input.buildableRectAreaM2, 1)} m²` : "—"} / ${input.freeRectAreaM2 != null ? `${fmtDecimal(input.freeRectAreaM2, 1)} m²` : "—"}`,
        ],
      },
    ]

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

    if (input.zkgjiDistances && input.zkgjiDistances.length > 0) {
      for (const util of input.zkgjiDistances) {
        landBlocks.push({
          id: `zkgji-${util.labelSl}`,
          kind: "table_row",
          datasetKey: "GURS_ZKGJI",
          tableCells: [
            `Komunalni vod (${safeStr(util.labelSl)})`,
            safeStr(util.distanceLabelSl),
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

    // ADR-01 two-row legalization for < 2006 HISA/POSLOVNO
    if (input.twoRowLegalization?.applicable) {
      const legBlocks: PdfBlock[] = [
        {
          id: "leg-heading",
          kind: "heading",
          datasetKey: "GURS_KN_STAVBE",
          keepWithNext: true,
          textLines: [
            "Preverba gradbenega in uporabnega dovoljenja (stavba pred 2006)",
          ],
        },
        ...input.twoRowLegalization.rows.map((row) => ({
          id: `leg-${row.regimeCode}`,
          kind: "table_row" as const,
          datasetKey: "GURS_KN_STAVBE" as DatasetKey,
          tableCells: [row.titleSl, row.conditionSl] as [string, string],
          claim: input.twoRowLegalization!.claim,
        })),
      ]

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

  if (inlineRegimes.length === 0) {
    regimeBlocks.push({
      id: "regimes-none",
      kind: "paragraph",
      datasetKey: "ZVKD_EVRD_RNPD",
      textLines: ["Na obravnavani lokaciji ni zaznanih varstvenih režimov."],
    })
  } else {
    for (const r of inlineRegimes) {
      const esdPart = r.esdId ? ` (EŠD ${r.esdId})` : ""
      const tierPart = r.tier ? ` [${r.tier}]` : ""
      regimeBlocks.push({
        id: `regime-inline-${r.id}`,
        kind: "table_row",
        datasetKey: "ZVKD_EVRD_RNPD",
        tableCells: [
          `${r.source}${tierPart}`,
          `${safeStr(r.nameSl)}${esdPart}`,
          r.severity,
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

  // 4. Dataset Provenance & Freshness Guard table (ADR-08)
  const provBlocks: PdfBlock[] = [
    {
      id: "prov-heading",
      kind: "heading",
      datasetKey: "GURS_KN_PARCELE",
      keepWithNext: true,
      textLines: ["Viri in svežina podatkov"],
    },
  ]

  for (const [key, entry] of Object.entries(input.provenance)) {
    if (!entry) continue
    const staleTag = entry.is_stale ? ` · ${STALE_DATASET_NOTICE_SL}` : ""
    provBlocks.push({
      id: `prov-${key}`,
      kind: "table_row",
      datasetKey: key as DatasetKey,
      tableCells: [
        key,
        `${entry.source} (stanje ${entry.as_of}${staleTag})`,
        entry.confidence,
      ],
    })
  }

  sections.push({
    id: "dataset_provenance",
    titleSl: "Viri in svežina podatkov",
    datasetKey: "GURS_KN_PARCELE",
    blocks: provBlocks,
  })

  return { sections, appendixRegimes }
}
