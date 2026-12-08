export interface PriceVersionDisplay {
  sku: string
  segment: "consumer" | "business"
  nameSl: string
  amountEur: number
  annualMonthlyEur?: number
  taxRegime: "non_vat" | "vat"
  vatRate: number | null
  billingPeriod: "one_off" | "monthly" | "annual"
  featuresSl: string[]
  highlighted?: boolean
}

export const NON_VAT_PRICE_LABEL = "Cena je končna. Nismo zavezanci za DDV."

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
      "Uradna in geometrijska površina",
      "Namenska raba (NRP %) in obstoječi FZ",
      "Informativni povzetek (1 stran / PDF)",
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
      "Spremljevalna datoteka GPKG",
      "100 m kontekstni pas",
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
      "Celotna analiza legalizacije (GZ-1C)",
      "Pravila OPN s citati in lokatorji",
      "Mnenjedajalci, tveganja in naslednji koraki",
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
    featuresSl: [
      "Prihranek 4,90 € glede na posamezni nakup",
      "Velja tudi za združeno gradbeno parcelo do 5 parcel",
      "Poročilo PDF, DRSV nevarnosti ter DXF in GPKG",
    ],
  },
  {
    sku: "bundle_deep_opn",
    segment: "consumer",
    nameSl: "Celoten paket z globinskim OPN (mestne občine)",
    amountEur: 39,
    taxRegime: "non_vat",
    vatRate: null,
    billingPeriod: "one_off",
    featuresSl: [
      "Verificirana določila občinskega odloka OPN in EUP",
      "Natančni parametri FZ, FI, odmikov in etažnosti",
      "Celoten paket PDF Dossier, DRSV, DXF in GPKG",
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
      "10 celotnih paketov/mes (PDF, DXF in GPKG)",
      "Neomejen samostojni DXF (poštena raba 100/dan)",
      "1 uporabnik, API 1 000 zahtev/mes",
      "Dokup paketa nad kvoto: 19,00 € / paket",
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
    featuresSl: [
      "30 celotnih paketov/mes (PDF, DXF in GPKG)",
      "So-blagovna podoba PDF (vaš logotip poleg geopodatki.si)",
      "3 uporabniki, shranjeni projekti v oblaku, API 5 000/mes",
      "Dokup paketa nad kvoto: 14,00 € / paket",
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
      "80 celotnih paketov/mes (PDF, DXF in GPKG)",
      "Bela oznaka (white-label): popoln vaš ovitek in barva",
      "5 uporabnikov, prioritetna podpora, API 20 000/mes",
      "Dokup paketa nad kvoto: 9,00 € / paket",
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
  packagesIncluded: 60,
  noteSl:
    "6-mesečni predplačniški zakup Pro (249,00 € za 6 mesecev, 60 paketov) prek nakazila na TRR (Revolut Business SEPA).",
} as const

export const ENTITLEMENT_MATRIX = {
  free: {
    monthlyReports: 0,
    overageEur: null,
    dxfFairUsePerDay: 0,
    batchMaxPerJob: 0,
    apiReqPerMonth: 0,
    seats: 1,
    watchlistParcels: 0,
    coBrand: false,
    whiteLabel: false,
    rollover: false,
  },
  pro: {
    monthlyReports: 10,
    overageEur: 19,
    dxfFairUsePerDay: 100,
    batchMaxPerJob: 0,
    apiReqPerMonth: 1000,
    seats: 1,
    watchlistParcels: 10,
    coBrand: false,
    whiteLabel: false,
    rollover: false,
  },
  pro_plus: {
    monthlyReports: 30,
    overageEur: 14,
    dxfFairUsePerDay: 100,
    batchMaxPerJob: 50,
    apiReqPerMonth: 5000,
    seats: 3,
    watchlistParcels: 50,
    coBrand: true,
    whiteLabel: false,
    rollover: false,
  },
  studio: {
    monthlyReports: 80,
    overageEur: 9,
    dxfFairUsePerDay: 100,
    batchMaxPerJob: 200,
    apiReqPerMonth: 20_000,
    seats: 5,
    watchlistParcels: 250,
    coBrand: true,
    whiteLabel: true,
    rollover: false,
  },
} as const
