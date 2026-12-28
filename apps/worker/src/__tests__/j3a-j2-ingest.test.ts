import { describe, expect, it } from "vitest"

import {
  aggregateEv361ParcelUnits,
  classifyEv361Entry,
  J3A_J2_ENDPOINTS,
  parseDbfDate,
  parseDbfNullableBigIntString,
  parseDbfNullableInt,
  sanitizeDbfString,
  shouldSkipKn124Shapefile,
} from "../j3a-j2-ingest.js"

describe("J3A/J2 ingest sanitizers & allowlist", () => {
  it("strips NUL bytes from DBF strings and coerces overflow stars to null", () => {
    expect(sanitizeDbfString("abc\0\0\0   ")).toBe("abc")
    expect(sanitizeDbfString("\0\0\0")).toBeNull()
    expect(parseDbfNullableInt("*******************")).toBeNull()
    expect(parseDbfNullableInt(" 42 ")).toBe(42)
    expect(parseDbfNullableBigIntString("*******************")).toBeNull()
    expect(parseDbfNullableBigIntString("10000021736")).toBe("10000021736")
    expect(parseDbfDate("00000000")).toBeNull()
    expect(parseDbfDate("20250513")).toBe("2025-05-13")
  })

  it("skips KN 124 BONITETE_line shapefile and keeps polygon shapefile", () => {
    expect(shouldSkipKn124Shapefile("KN_SLO_BONITETE_BONITETE_line.shp")).toBe(
      true
    )
    expect(
      shouldSkipKn124Shapefile("KN_SLO_BONITETE_BONITETE_poligon.shp")
    ).toBe(false)
  })

  it("uses EMV 128 static file endpoint without /file suffix", () => {
    expect(J3A_J2_ENDPOINTS.emv128).toMatch(/\/groups\/128\/files\/321$/)
  })

  it("enforces EV 361 strict allowlist rejecting personal/ownership CSVs", () => {
    expect(
      classifyEv361Entry(
        "EV_SLO_EVIDENCA_VREDNOTENJA_lastnik_povezanih_parcel_20261226.csv"
      )
    ).toBeNull()
    expect(
      classifyEv361Entry("EV_SLO_EVIDENCA_VREDNOTENJA_OSEBA_20261226.csv")
    ).toBeNull()
    expect(
      classifyEv361Entry("EV_SLO_EVIDENCA_VREDNOTENJA_PARCELA_20261226.csv")
    ).toBe("PARCELA")
    expect(
      classifyEv361Entry("EV_SLO_EVIDENCA_VREDNOTENJA_PARC_ENOTA_20261226.csv")
    ).toBe("PARC_ENOTA")
    expect(
      classifyEv361Entry(
        "EV_SLO_EVIDENCA_VREDNOTENJA_DEL_STAVBE_ENOTA_20261226.csv"
      )
    ).toBe("DEL_STAVBE_ENOTA")
    expect(
      classifyEv361Entry("EV_SLO_EVIDENCA_VREDNOTENJA_SIF_MODEL_20261226.csv")
    ).toBe("SIF_MODEL")
  })

  it("joins PARC_ENOTA to PARCELA by EID_PARCELA and aggregates multiple units", () => {
    const out = aggregateEv361ParcelUnits(
      [
        {
          eidParcela: "100100000000123456",
          koSifko: 1727,
          parcela: "100/1",
          povrsinaM2: 1000,
        },
      ],
      [
        {
          idParcEnota: "PE1",
          eidParcela: "100100000000123456",
          idModel: "PPL",
          delezPovrsine: 60,
          raven: "12",
          posplosenaVrednost: 90000,
        },
        {
          idParcEnota: "PE2",
          eidParcela: "100100000000123456",
          idModel: "KME",
          delezPovrsine: 40,
          raven: "5",
          posplosenaVrednost: 10000,
        },
      ]
    )

    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({
      eid: "100100000000123456",
      koId: 1727,
      parcelNo: "100/1",
      modelCode: "PPL",
      valueLevel: "12",
      generalizedValueEur: 100000,
      valueEurM2: 100,
      subjectType: "parcel",
      matchMethod: "eid",
      refDate: "2025-01-01",
    })
    expect(out[0]?.modelBreakdown).toHaveLength(2)
  })
})
