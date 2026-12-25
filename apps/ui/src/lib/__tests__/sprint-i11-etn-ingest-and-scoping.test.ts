import fs from "node:fs"
import path from "node:path"

import { describe, expect, it } from "vitest"

import {
  VERIFIED_REGISTER_PROVENANCE_COPY_SL,
  buildVerifiedRegisterMetaLabel,
} from "@/components/elementary/VerifiedRegisterProvenanceStrip"
import type { GeoQueryClient } from "@/lib/geo-db"
import {
  ETN_MIN_NATIONAL_ROWS,
  formatEtnDisplay,
  loadMunicipalityCadastreStats,
} from "@/lib/obcine-stats"

import {
  classifyEtnCsvKind,
  joinKnpRecords,
  normalizeEtnDate,
  parseEtnSaleRow,
  parsePosliRow,
  parseSlovenianNumber,
  resolveEtnHeaderIndices,
  resolvePosliHeaderIndices,
  splitCsvLine,
} from "../../../../../scripts/ingest-gurs-etn.mjs"

const REPO_ROOT = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "..",
  ".."
)

describe("Sprint I11 — GURS ETN bulk ingest, 212-muni scoping & provenance", () => {
  it("parses official GURS ETN KNP headers, Slovenian numbers, DD.MM.YYYY dates, and filters outliers", () => {
    const headerLine =
      "ID_POSLA;TRZNOST_POSLA;EN_DEL;NEPOVEZANI;VRSTA_DELA_STAVBE;IME_OBCINE;SIFRA_KO;LETO_IZGRADNJE_STAVBE;PRODANA_POVRSINA;UPORABNA_POVRSINA;POGODBENA_CENA_ODSKODNINA;DATUM_SKLENITVE_POGODBE;E_CENTROID;N_CENTROID"
    const header = resolveEtnHeaderIndices(headerLine)
    const now = new Date()
    const today = now.toISOString().slice(0, 10)
    const [yyyy, mm, dd] = today.split("-")
    const slDate = `${dd}.${mm}.${yyyy}`

    expect(parseSlovenianNumber("1.234,56")).toBe(1234.56)
    expect(parseSlovenianNumber("256000,00")).toBe(256000)
    expect(normalizeEtnDate(slDate)).toBe(today)
    expect(splitCsvLine('"Ljubljana; Center";1;250000', ";")).toEqual([
      "Ljubljana; Center",
      "1",
      "250000",
    ])

    const validLine = `100001;1;1;1;stanovanje;Krško;1325;1985;72,5;65,0;"149.500,00";${slDate};537800,1;89400,2`
    const parsed = parseEtnSaleRow(validLine, header, "2020-01-01")
    expect(parsed).not.toBeNull()
    expect(parsed?.externalTxId).toBe("100001")
    expect(parsed?.statisticalDistrict).toBe("Krško")
    expect(parsed?.koId).toBe(1325)
    expect(parsed?.priceEur).toBe(149500)
    expect(parsed?.priceEurM2).toBe(2300)
    expect(parsed?.contractDate).toBe(today)

    // Invalid price <= 0 skipped
    const zeroPriceLine = `100002;1;1;1;stanovanje;Krško;1325;1985;72,5;65,0;0;${slDate};537800;89400`
    expect(parseEtnSaleRow(zeroPriceLine, header, "2020-01-01")).toBeNull()

    // Missing area -> null price_eur_m2 -> skipped
    const noAreaLine = `100003;1;1;1;stanovanje;Krško;1325;1985;;;149500;${slDate};537800;89400`
    expect(parseEtnSaleRow(noAreaLine, header, "2020-01-01")).toBeNull()

    // Non-market row skipped
    const nonMarketLine = `100004;0;1;1;stanovanje;Krško;1325;1985;72,5;65,0;100000;${slDate};537800;89400`
    expect(parseEtnSaleRow(nonMarketLine, header, "2020-01-01")).toBeNull()

    // Stale contract date skipped
    const staleLine = `100005;1;1;1;stanovanje;Krško;1325;1985;72,5;65,0;100000;15.01.2019;537800;89400`
    expect(parseEtnSaleRow(staleLine, header, "2023-01-01")).toBeNull()
  })

  it("scopes ETN stats for Krško (054) even when parcel_public_view has 0 rows", async () => {
    const queries: { text: string; params?: unknown[] }[] = []
    const mockPool: GeoQueryClient = {
      query: async <T>(text: string, params?: unknown[]) => {
        queries.push({ text, params })
        if (text.includes("cadastre.opn_eup_zones")) {
          return { rows: [{ cnt: 18 }] as T[] }
        }
        if (text.includes("cadastre.parcel_public_view")) {
          return { rows: [] as T[] }
        }
        if (text.includes("cadastre.dataset_snapshot")) {
          return { rows: [{ as_of: "2026-12-20" }] as T[] }
        }
        if (
          text.includes("cadastre.etn_sales") &&
          !text.includes("percentile_cont")
        ) {
          return { rows: [{ cnt: 12500 }] as T[] }
        }
        if (
          text.includes("cadastre.etn_sales") &&
          text.includes("percentile_cont")
        ) {
          return { rows: [{ cnt: 48, med: "1890" }] as T[] }
        }

        return { rows: [] as T[] }
      },
    }

    const stats = await loadMunicipalityCadastreStats(mockPool, {
      obcinaSifra: "054",
      obcinaName: "Krško",
    })

    expect(stats.parcelCount).toBe(0)
    expect(stats.koList).toEqual([])
    expect(stats.etnNationalPricedCount).toBe(12500)
    expect(stats.etnSampleCount).toBe(48)
    expect(stats.etnMedianEurM2).toBe(1890)
    expect(stats.etnDatasetAsOf).toBe("2026-12-20")

    const etnQuery = queries.find(
      (q) =>
        q.text.includes("cadastre.etn_sales") &&
        q.text.includes("percentile_cont")
    )
    expect(etnQuery?.params).toEqual([
      ["krško", "občina krško", "mestna občina krško"],
      [],
    ])

    const display = formatEtnDisplay(stats)
    expect(display.primary).toBe("1.890 €/m²")
    expect(display.detail).toContain(
      "n = 48 primerljivih poslov (zadnjih 24 mesecev · tržni posli · GURS ETN"
    )
    expect(ETN_MIN_NATIONAL_ROWS).toBe(500)
  })

  it("joins multi-CSV GURS ETN KNP exports (POSLI + DELISTAVB + ZEMLJISCA) by ID_POSLA", () => {
    expect(classifyEtnCsvKind("ETN_SLO_2026_KNP_POSLI_1.csv")).toBe("posli")
    expect(classifyEtnCsvKind("ETN_SLO_2026_KNP_DELISTAVB_1.csv")).toBe(
      "delistavb"
    )
    expect(classifyEtnCsvKind("ETN_SLO_2026_KNP_ZEMLJISCA_1.csv")).toBe(
      "zemljisca"
    )

    const now = new Date()
    const today = now.toISOString().slice(0, 10)
    const pHeader = resolvePosliHeaderIndices(
      "ID_POSLA;TRZNOST_POSLA;NEPOVEZANI;POGODBENA_CENA_ODSKODNINA;DATUM_SKLENITVE_POGODBE"
    )
    const deals = new Map()
    const d1 = parsePosliRow(`2001;1;1;240000;${today}`, pHeader, "2020-01-01")
    const d2 = parsePosliRow(`2002;1;1;150000;${today}`, pHeader, "2020-01-01")
    const dMulti = parsePosliRow(
      `2003;1;1;300000;${today}`,
      pHeader,
      "2020-01-01"
    )
    if (d1) deals.set(d1.externalTxId, d1)
    if (d2) deals.set(d2.externalTxId, d2)
    if (dMulti) deals.set(dMulti.externalTxId, dMulti)

    const units = new Map([
      [
        "2001",
        {
          count: 1,
          propertyType: "stanovanje",
          buildingType: null,
          statisticalDistrict: "Ljubljana",
          koId: 1736,
          yearBuilt: 1995,
          areaNetM2: 64,
          areaUsableM2: 60,
          d96X: 462100,
          d96Y: 100900,
        },
      ],
      [
        "2002",
        {
          count: 1,
          propertyType: "zemljisce",
          buildingType: null,
          statisticalDistrict: "Krško",
          koId: 1325,
          yearBuilt: null,
          areaNetM2: 1000,
          areaUsableM2: null,
          d96X: 537800,
          d96Y: 89400,
        },
      ],
      [
        "2003",
        {
          count: 2,
          propertyType: "stanovanje",
          buildingType: null,
          statisticalDistrict: "Ljubljana",
          koId: 1736,
          yearBuilt: 2010,
          areaNetM2: 90,
          areaUsableM2: 80,
          d96X: 462100,
          d96Y: 100900,
        },
      ],
    ])

    const joined = joinKnpRecords(deals, units)
    expect(joined).toHaveLength(2)
    expect(joined.map((r) => r.externalTxId)).toEqual(["2001", "2002"])
    expect(joined[0]?.priceEurM2).toBe(4000)
    expect(joined[1]?.priceEurM2).toBe(150)
  })

  it("enforces zero dosje and truthful live/sample state in provenance copy", () => {
    expect(VERIFIED_REGISTER_PROVENANCE_COPY_SL.toLowerCase()).not.toContain(
      "dosje"
    )
    expect(VERIFIED_REGISTER_PROVENANCE_COPY_SL).toContain(
      "8+ uradnih registrov"
    )
    expect(VERIFIED_REGISTER_PROVENANCE_COPY_SL).toContain("brez AI ugibanja")

    expect(
      buildVerifiedRegisterMetaLabel({
        etnAsOf: "2026-12-20",
        etnIsFull: false,
      })
    ).toBe("GURS ETN: v pripravi")
    expect(
      buildVerifiedRegisterMetaLabel({ etnAsOf: "2026-12-20", etnIsFull: true })
    ).toBe("GURS ETN stanje: 2026-12-20")

    const runbookPath = path.join(REPO_ROOT, "docs/runbooks/gurs-etn-ingest.md")
    const runbook = fs.readFileSync(runbookPath, "utf8")
    expect(runbook.split(/\r?\n/).length).toBeLessThanOrEqual(80)
    expect(runbook).toContain("ipi.eprostor.gov.si")
    expect(runbook).toContain("podatki.gov.si")
    expect(runbook).toContain("node scripts/ingest-gurs-etn.mjs")
    expect(runbook.toLowerCase()).not.toContain("dosje")
  })
})
