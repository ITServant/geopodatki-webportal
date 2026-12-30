import {
  getFeatureLimit,
  isFeatureEnabled,
  type FeatureEntitlementTier,
} from "./feature-entitlements.js"

export interface PriceVersionDisplay {
  sku: string
  segment: "consumer" | "business" | "credits"
  nameSl: string
  amountEur: number
  annualMonthlyEur?: number
  taxRegime: "non_vat" | "vat"
  vatRate: number | null
  billingPeriod: "one_off" | "monthly" | "annual"
  featuresSl: string[]
  highlighted?: boolean
  highlightBadgeSl?: string
  creditsTotal?: number
  validityMonths?: number
  priceVersionId?: string
}

export const NON_VAT_PRICE_LABEL =
  "Cene so končne. Nismo zavezanci za DDV (1. odst. 94. člena ZDDV-1)."

export const CONSUMER_RATE_CARD: readonly PriceVersionDisplay[] = [
  {
    sku: "summary_free",
    segment: "consumer",
    nameSl: "Informativni povzetek",
    amountEur: 0,
    taxRegime: "non_vat",
    vatRate: null,
    billingPeriod: "one_off",
    featuresSl: [
      "Zemljevid in javni /povzetek",
      "Uradna in geometrijska površina + urejenost meje",
      "Namenska raba (NRP %) in obstoječi FZ",
      "Informativni povzetek (1 stran / PDF) brez prijave",
    ],
  },
  {
    sku: "dxf_only",
    segment: "consumer",
    nameSl: "CAD paket (DXF in GPKG)",
    amountEur: 9.9,
    taxRegime: "non_vat",
    vatRate: null,
    billingPeriod: "one_off",
    featuresSl: [
      "AutoCAD R2018 DXF v EPSG:3794 (D96/TM)",
      "Spremljevalna datoteka GPKG (parcele, stavbe, raba)",
      "100 m kontekstni pas okoli parcele",
    ],
  },
  {
    sku: "pdf_report",
    segment: "consumer",
    nameSl: "Poročilo o nepremičnini",
    amountEur: 14.9,
    taxRegime: "non_vat",
    vatRate: null,
    billingPeriod: "one_off",
    featuresSl: [
      "Celotna analiza legalizacije (GZ-1 / GZ-1B / GZ-1C) s preverjanjem tlorisa stavb",
      "3 kompozitni indeksi (0–100) z izključitvenimi omejitvami",
      "Odprti prostorski podatki: ETN ocena vrednosti, priključni pasovi ZKGJI, LiDAR in FTTH",
      "Pregled namenske rabe OPN, mnenjedajalci in naslednji koraki",
    ],
  },
  {
    sku: "pdf_report_investor",
    segment: "consumer",
    nameSl: "Investicijsko poročilo za stanovanje",
    amountEur: 19.9,
    taxRegime: "non_vat",
    vatRate: null,
    billingPeriod: "one_off",
    featuresSl: [
      "Vse iz Poročila o nepremičnini (14,90 €), plus:",
      "Bruto najemni donos (ETN najem × 12 / ETN prodaja) in doba vračila",
      "Percentil €/m² v katastrski občini ter IQR/mediana razpršenost",
      "Primerjalna tabela 3 primerljivih poslov (ETN)",
    ],
  },
  {
    sku: "bundle_pdf_dxf",
    segment: "consumer",
    nameSl: "Celoten paket (Poročilo, DXF in GPKG)",
    amountEur: 19.9,
    taxRegime: "non_vat",
    vatRate: null,
    billingPeriod: "one_off",
    highlighted: true,
    highlightBadgeSl: "Najpogostejša izbira · Prihranite 4,90 €",
    featuresSl: [
      "Prihranek 4,90 € glede na posamezni nakup",
      "Vključuje celotno Poročilo PDF + kompozitne indekse + odprte prostorske podatke",
      "Velja tudi za združeno gradbeno parcelo do 5 parcel",
      "AutoCAD R2018 DXF in GPKG s 100 m kontekstnim pasom",
    ],
  },
  {
    sku: "bundle_deep_opn",
    segment: "consumer",
    nameSl: "Celoten paket z globinskim OPN (mestne občine)",
    amountEur: 39.9,
    taxRegime: "non_vat",
    vatRate: null,
    billingPeriod: "one_off",
    featuresSl: [
      "Vse iz Celotnega paketa (19,90 €: PDF, kompozitni indeksi, odprti prostorski podatki, DXF in GPKG)",
      "Dodatek globinskega OPN: EUP referenca in do 8 vsebinskih dobesednih členov odloka",
      "Pokritost velja za 12 mestnih občin (kjer so digitalizirana določila EUP)",
    ],
  },
]

export const CREDIT_PACK_RATE_CARD: readonly PriceVersionDisplay[] = [
  {
    sku: "pack_5",
    segment: "credits",
    nameSl: "Projektna zaloga 5 kreditov",
    amountEur: 79,
    taxRegime: "non_vat",
    vatRate: null,
    billingPeriod: "one_off",
    creditsTotal: 5,
    validityMonths: 12,
    featuresSl: [
      "1 kredit = Celoten paket (PDF, DXF, GPKG)",
      "2 kredita = Celoten paket z globinskim OPN (ali +1 kredit za nadgradnjo obstoječega)",
      "79,00 € namesto 99,50 € (5× 19,90 €) · prihranek 20,50 €",
      "Veljavnost 12 mesecev od plačila · enoten račun brez naročnine",
    ],
  },
  {
    sku: "pack_10",
    segment: "credits",
    nameSl: "Projektna zaloga 10 kreditov",
    amountEur: 139,
    taxRegime: "non_vat",
    vatRate: null,
    billingPeriod: "one_off",
    highlighted: true,
    highlightBadgeSl: "Najboljša vrednost",
    creditsTotal: 10,
    validityMonths: 12,
    featuresSl: [
      "1 kredit = Celoten paket (PDF, DXF, GPKG)",
      "2 kredita = Celoten paket z globinskim OPN (ali +1 kredit za nadgradnjo obstoječega)",
      "139,00 € namesto 199,00 € (10× 19,90 €) · prihranek 60,00 €",
      "Veljavnost 12 mesecev od plačila · enoten račun brez naročnine",
    ],
  },
]

export const BUSINESS_RATE_CARD: readonly PriceVersionDisplay[] = [
  {
    sku: "b2b_pro_monthly",
    segment: "business",
    nameSl: "Pro",
    amountEur: 49,
    annualMonthlyEur: 39.2,
    taxRegime: "non_vat",
    vatRate: null,
    billingPeriod: "monthly",
    featuresSl: [
      "7 poročil / celotnih paketov na mesec (PDF, DXF in GPKG)",
      "60 DXF izvozov/mes",
      "1 uporabnik, API 1.000 zahtev/mes",
      "Dodatna poročila: enkratni nakup ali nadgradnja paketa",
    ],
  },
  {
    sku: "b2b_pro_plus_monthly",
    segment: "business",
    nameSl: "Pro+",
    amountEur: 99,
    annualMonthlyEur: 79.2,
    taxRegime: "non_vat",
    vatRate: null,
    billingPeriod: "monthly",
    highlighted: true,
    highlightBadgeSl: "Najbolj priljubljeno",
    featuresSl: [
      "Vse iz paketa Pro, plus:",
      "25 poročil / celotnih paketov na mesec (vključno z globinskim OPN)",
      "200 DXF izvozov/mes",
      "Lasten logotip na PDF poročilih, 3 uporabniki, API 5.000 zahtev/mes",
      "Dodatna poročila: enkratni nakup ali nadgradnja paketa",
    ],
  },
  {
    sku: "b2b_studio_monthly",
    segment: "business",
    nameSl: "Studio",
    amountEur: 199,
    annualMonthlyEur: 159.2,
    taxRegime: "non_vat",
    vatRate: null,
    billingPeriod: "monthly",
    featuresSl: [
      "Vse iz paketa Pro+, plus:",
      "70 poročil / celotnih paketov na mesec (vključno z globinskim OPN)",
      "500 DXF izvozov/mes",
      "Bela oznaka (white-label), 5 uporabnikov, API 20.000 zahtev/mes",
      "Dodatna poročila: enkratni nakup ali nadgradnja paketa",
    ],
  },
]

export const ANNUAL_BUSINESS_RATE_CARD: readonly PriceVersionDisplay[] = [
  {
    sku: "b2b_pro_annual",
    segment: "business",
    nameSl: "Pro (letna naročnina, -20 %)",
    amountEur: 470.4,
    annualMonthlyEur: 39.2,
    taxRegime: "non_vat",
    vatRate: null,
    billingPeriod: "annual",
    featuresSl: BUSINESS_RATE_CARD[0]!.featuresSl,
  },
  {
    sku: "b2b_pro_plus_annual",
    segment: "business",
    nameSl: "Pro+ (letna naročnina, -20 %)",
    amountEur: 950.4,
    annualMonthlyEur: 79.2,
    taxRegime: "non_vat",
    vatRate: null,
    billingPeriod: "annual",
    highlighted: true,
    featuresSl: BUSINESS_RATE_CARD[1]!.featuresSl,
  },
  {
    sku: "b2b_studio_annual",
    segment: "business",
    nameSl: "Studio (letna naročnina, -20 %)",
    amountEur: 1910.4,
    annualMonthlyEur: 159.2,
    taxRegime: "non_vat",
    vatRate: null,
    billingPeriod: "annual",
    featuresSl: BUSINESS_RATE_CARD[2]!.featuresSl,
  },
]

export const SUBSCRIBER_TOPUP_OPTIONS = {
  topup_pro_single: {
    sku: "topup_pro_single",
    requiredTier: "pro",
    allowedParentSkus: [
      "b2b_pro_monthly",
      "b2b_pro_annual",
      "b2b_pro_prepaid_6m",
    ],
    nameSl: "Dokup paketa — naročnik Pro",
    amountEur: 19,
  },
  topup_pro_plus_single: {
    sku: "topup_pro_plus_single",
    requiredTier: "pro_plus",
    allowedParentSkus: ["b2b_pro_plus_monthly", "b2b_pro_plus_annual"],
    nameSl: "Dokup paketa — naročnik Pro+",
    amountEur: 14,
  },
  topup_studio_single: {
    sku: "topup_studio_single",
    requiredTier: "studio",
    allowedParentSkus: ["b2b_studio_monthly", "b2b_studio_annual"],
    nameSl: "Dokup paketa — naročnik Studio",
    amountEur: 9,
  },
} as const

export const PREPAID_PRO_SEPA_OPTION = {
  sku: "b2b_pro_prepaid_6m",
  nameSl: "6-mesečni predplačniški zakup Pro",
  amountEur: 249,
  months: 6,
  // Single source of truth is ENTITLEMENT_MATRIX.pro.monthlyReports (7): the
  // prepaid contract is 6 × the monthly Pro quota (D10 divergence reconciled).
  packagesIncluded: 42,
  noteSl:
    "6-mesečni predplačniški zakup Pro (249,00 € za 6 mesecev, 6× mesečna kvota Pro) prek SEPA nakazila na račun podjetja s 15-dnevnim rokom plačila.",
} as const

/** 6 × Pro monthly quota — derived so every caller reads from ENTITLEMENT_MATRIX. */
export function prepaidProPackagesIncluded(): number {
  return ENTITLEMENT_MATRIX.pro.monthlyReports * PREPAID_PRO_SEPA_OPTION.months
}

export type EntitlementTier = keyof typeof ENTITLEMENT_MATRIX

export const DXF_OVERAGE_UNIT_EUR = 0.6

function tierEntitlementsFromSeed(
  tier: Extract<FeatureEntitlementTier, "free" | "pro" | "pro_plus" | "studio">,
  pricing: {
    dxfOverageEur: number | null
    overageEur: number | null
    batchMaxPerJob: number
  }
) {
  const monthlyDxfIncluded = getFeatureLimit("dxf_gpkg_export", tier)

  return {
    monthlyReports: getFeatureLimit("pdf_v4_audited", tier),
    monthlyDxfIncluded,
    dxfOverageEur: pricing.dxfOverageEur,
    deepOpnIncluded: isFeatureEnabled("deep_opn_articles", tier),
    overageEur: pricing.overageEur,
    dxfFairUsePerDay: monthlyDxfIncluded,
    batchMaxPerJob: pricing.batchMaxPerJob,
    apiReqPerMonth: getFeatureLimit("api_req_per_month", tier),
    seats: getFeatureLimit("seats", tier),
    watchlistParcels: getFeatureLimit("j5_watchlist_alerts", tier),
    coBrand: isFeatureEnabled("branding_co_brand", tier),
    whiteLabel: isFeatureEnabled("branding_white_label", tier),
    rollover: false,
  } as const
}

/**
 * @deprecated Derive gates and limits from `FEATURE_ENTITLEMENT_SEED` /
 * `resolveFeatureEntitlement()` (mirrored in `ops.feature_entitlement`).
 * Kept for 1-release backward compatibility.
 */
export const ENTITLEMENT_MATRIX = {
  free: tierEntitlementsFromSeed("free", {
    dxfOverageEur: null,
    overageEur: null,
    batchMaxPerJob: 0,
  }),
  pro: tierEntitlementsFromSeed("pro", {
    dxfOverageEur: 0.6,
    overageEur: 19,
    batchMaxPerJob: 0,
  }),
  pro_plus: tierEntitlementsFromSeed("pro_plus", {
    dxfOverageEur: 0.6,
    overageEur: 14,
    batchMaxPerJob: 50,
  }),
  studio: tierEntitlementsFromSeed("studio", {
    dxfOverageEur: 0.6,
    overageEur: 9,
    batchMaxPerJob: 200,
  }),
} as const
