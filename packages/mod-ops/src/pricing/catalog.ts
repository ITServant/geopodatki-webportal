export interface PriceVersionDisplay {
  sku: string
  segment: "consumer" | "business" | "credits"
  nameSl: string
  amountEur: number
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
      "Vodni žig informativni povzetek (2-stranski PDF)",
    ],
  },
  {
    sku: "dxf_only",
    segment: "consumer",
    nameSl: "DXF + GPKG izvoz",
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
    nameSl: "Poročilo o nepremičnini (PDF)",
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
    nameSl: "Paket poročilo + DXF + GPKG",
    amountEur: 19.9,
    taxRegime: "non_vat",
    vatRate: null,
    billingPeriod: "one_off",
    highlighted: true,
    featuresSl: [
      "Poročilo o nepremičnini (PDF)",
      "Geodetski izvoz DXF (EPSG:3794) + GPKG",
      "Vsa opozorila o stroških in pravni pogoji",
    ],
  },
  {
    sku: "pack_3_bundles",
    segment: "consumer",
    nameSl: "Paket 3 × (poročilo + DXF)",
    amountEur: 49,
    taxRegime: "non_vat",
    vatRate: null,
    billingPeriod: "one_off",
    featuresSl: [
      "3 × celoten paket poročilo + DXF + GPKG",
      "18 % popust za primerjavo več parcel",
      "Veljavnost 12 mesecev brez naročnine",
    ],
  },
]

export const BUSINESS_RATE_CARD: readonly PriceVersionDisplay[] = [
  {
    sku: "b2b_pro_monthly",
    segment: "business",
    nameSl: "Pro",
    amountEur: 49,
    taxRegime: "non_vat",
    vatRate: null,
    billingPeriod: "monthly",
    featuresSl: [
      "8 poročil/mesec (brez prenosa v naslednji mesec)",
      "Neomejen DXF (poštena raba 200/dan)",
      "API 1 000 zahtev/mesec, 1 sedež, 10 parcel na seznamu",
      "Presežek nad kvoto: 7,50 € / poročilo",
    ],
  },
  {
    sku: "b2b_pro_plus_monthly",
    segment: "business",
    nameSl: "Pro+",
    amountEur: 99,
    taxRegime: "non_vat",
    vatRate: null,
    billingPeriod: "monthly",
    highlighted: true,
    featuresSl: [
      "25 poročil/mesec (brez prenosa v naslednji mesec)",
      "Paketni izvoz CSV → DXF (50/opravilo)",
      "API 5 000 zahtev/mesec, 3 sedeži, 50 parcel, 1 predloga",
      "Presežek nad kvoto: 6,50 € / poročilo",
    ],
  },
  {
    sku: "b2b_studio_monthly",
    segment: "business",
    nameSl: "Studio",
    amountEur: 189,
    taxRegime: "non_vat",
    vatRate: null,
    billingPeriod: "monthly",
    featuresSl: [
      "60 poročil/mesec (brez prenosa v naslednji mesec)",
      "Paketni izvoz 200/opravilo, API 20 000 zahtev/mesec",
      "5 sedežev, 250 parcel, lastna blagovna znamka + .docx, prednostna podpora",
      "Presežek nad kvoto: 5,50 € / poročilo",
    ],
  },
]

export const CREDITS_RATE_CARD: readonly PriceVersionDisplay[] = [
  {
    sku: "credits_10",
    segment: "credits",
    nameSl: "10 kreditov",
    amountEur: 129,
    taxRegime: "non_vat",
    vatRate: null,
    billingPeriod: "one_off",
    featuresSl: [
      "12,90 € na poročilo (13 % popust)",
      "Veljavnost 24 mesecev, brez samodejnega podaljšanja",
    ],
  },
  {
    sku: "credits_25",
    segment: "credits",
    nameSl: "25 kreditov",
    amountEur: 289,
    taxRegime: "non_vat",
    vatRate: null,
    billingPeriod: "one_off",
    featuresSl: [
      "11,56 € na poročilo (22 % popust)",
      "Veljavnost 24 mesecev, brez samodejnega podaljšanja",
    ],
  },
]

export const ENTITLEMENT_MATRIX = {
  free: {
    monthlyReports: 0,
    overageEur: null,
    dxfFairUsePerDay: 0,
    batchMaxPerJob: 0,
    apiReqPerMonth: 0,
    seats: 1,
    watchlistParcels: 0,
    whiteLabel: false,
    rollover: false,
  },
  pro: {
    monthlyReports: 8,
    overageEur: 7.5,
    dxfFairUsePerDay: 200,
    batchMaxPerJob: 0,
    apiReqPerMonth: 1000,
    seats: 1,
    watchlistParcels: 10,
    whiteLabel: false,
    rollover: false,
  },
  pro_plus: {
    monthlyReports: 25,
    overageEur: 6.5,
    dxfFairUsePerDay: 200,
    batchMaxPerJob: 50,
    apiReqPerMonth: 5000,
    seats: 3,
    watchlistParcels: 50,
    whiteLabel: true,
    rollover: false,
  },
  studio: {
    monthlyReports: 60,
    overageEur: 5.5,
    dxfFairUsePerDay: 200,
    batchMaxPerJob: 200,
    apiReqPerMonth: 20_000,
    seats: 5,
    watchlistParcels: 250,
    whiteLabel: true,
    rollover: false,
  },
} as const
