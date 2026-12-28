import type { SqlExecutor } from "@itservant/core/worker"
import { describe, expect, it } from "vitest"

import {
  aggregateEv361ParcelUnits,
  buildCsvHeaderIndex,
  classifyEv361Entry,
  createAsyncBatchFlusher,
  detectCsvDelimiter,
  extractEmv128ModelCode,
  ingestEv361FromStaging,
  ingestEv361Valuations,
  ingestKn155SubdivisionConsentZones,
  J3A_J2_ENDPOINTS,
  mapEmv128Feature,
  mapEv361ParcEnotaCsvRow,
  mapEv361ParcelCsvRow,
  mapKn124Feature,
  mapKn155Feature,
  mapKn156Feature,
  parseCsvLine,
  parseDbfDate,
  parseDbfHeader,
  parseDbfNullableBigIntString,
  parseDbfNullableInt,
  parseShpPolygonToWkt,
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
      classifyEv361Entry(
        "EV_SLO_EVIDENCA_VREDNOTENJA_po_parc_enota_20261226.csv"
      )
    ).toBeNull()
    expect(
      classifyEv361Entry("EV_SLO_EVIDENCA_VREDNOTENJA_po_parcela_20261226.csv")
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

describe("J3A/J2 SHP/DBF & EV 361 CSV parsers and mappers", () => {
  it("maps KN 155, KN 156, KN 124, and EMV 128 features cleanly", () => {
    const wkt = "MULTIPOLYGON(((0 0, 10 0, 10 10, 0 0)))"

    const kn155 = mapKn155Feature(
      {
        EID_OMEJIT: "100155\0 ",
        VRSTA_ID: "3",
        OB_ID: "********",
        PA_ID: "***",
        OPOMBA: "test\0opomba",
        DATUM_SYS: "20250513",
      },
      wkt
    )
    expect(kn155).toMatchObject({
      eidOmejit: "100155",
      vrstaId: 3,
      obId: null,
      datumSys: "2025-05-13",
    })

    const kn156 = mapKn156Feature(
      {
        POSEBNI_RE: "10000021736",
        VODOVARSTV: "*******************",
        GOZDNI_REZ: "*******************",
        VAROVALNI_: "12345",
        MASKA_OOM: "01010100   ",
        DATUM_SYS: "20250101",
      },
      wkt
    )
    expect(kn156).toMatchObject({
      posebniReId: "10000021736",
      vodovarstvId: null,
      gozdniRezId: null,
      varovalniId: "12345",
      maskaOom: "01010100",
    })

    const kn124 = mapKn124Feature(
      {
        EID_BONITE: "B-1",
        BONITETA: "65",
        POVRSINA: "1234,50",
        TOCKE_TLA: "20",
      },
      wkt
    )
    expect(kn124).toMatchObject({
      eidBonite: "B-1",
      boniteta: 65,
      povrsinaM2: 1234.5,
      tockeTla: 20,
    })

    const modelCode = extractEmv128ModelCode(
      "/cache/EMV_SLO_OBMOCJA_VREDNOTENJA_STA_20250101.shp"
    )
    expect(modelCode).toBe("STA")
    const emv = mapEmv128Feature(
      {
        ID_OBMOCJA: "9001",
        IME_OBMOCJ: "Ljubljana Center",
        VREDNOSTNA: "15",
        VELJA_OD: "20250101",
      },
      wkt,
      modelCode
    )
    expect(emv).toMatchObject({
      modelCode: "STA",
      zoneId: "9001",
      zoneName: "Ljubljana Center",
      valueLevel: 15,
      refDate: "2025-01-01",
    })

    const emvRealDbf = mapEmv128Feature(
      {
        IME: "DRZ_1550943",
        MODEL: "DRZ",
        ID: "1550943",
        ST_RAVNI: "14",
        DAT_VELJ: "2025-05-13",
      },
      wkt,
      "DRZ"
    )
    expect(emvRealDbf).toMatchObject({
      modelCode: "DRZ",
      zoneId: "1550943",
      zoneName: "DRZ_1550943",
      valueLevel: 14,
      validFrom: "2025-05-13",
      refDate: "2025-01-01",
    })
  })

  it("handles EV 361 CSV headers with BOM, semicolon delimiters, quotes, and decimal commas", () => {
    const parcelHeader = "\u{FEFF}eid_parcela;ko_sifko;parcela;povrsina"
    const delim = detectCsvDelimiter(parcelHeader)
    expect(delim).toBe(";")
    const pIdx = buildCsvHeaderIndex(parseCsvLine(parcelHeader, delim))
    const pRow = mapEv361ParcelCsvRow(
      pIdx,
      parseCsvLine('100100000000123456;1727;"100/1";1.250,50', delim)
    )
    expect(pRow).toEqual({
      eidParcela: "100100000000123456",
      koSifko: 1727,
      parcela: "100/1",
      povrsinaM2: 1250.5,
    })

    const unitHeader =
      "ID_PARC_ENOTA,EID_PARCELA,MODEL_CODE,DELEZ,VREDNOSTNA_RAVEN,POSP_VREDNOST"
    const uDelim = detectCsvDelimiter(unitHeader)
    expect(uDelim).toBe(",")
    const uIdx = buildCsvHeaderIndex(parseCsvLine(unitHeader, uDelim))
    const uRow = mapEv361ParcEnotaCsvRow(
      uIdx,
      parseCsvLine("PE1,100100000000123456,PPL,100,14,152000.75", uDelim)
    )
    expect(uRow).toEqual({
      idParcEnota: "PE1",
      eidParcela: "100100000000123456",
      idModel: "PPL",
      delezPovrsine: 100,
      raven: "14",
      posplosenaVrednost: 152000.75,
    })
  })

  it("parses synthetic DBF header and SHP Polygon record to MULTIPOLYGON WKT", () => {
    const headerBuf = Buffer.alloc(65)
    headerBuf.writeUInt32LE(3, 4) // numRecords
    headerBuf.writeUInt16LE(65, 8) // headerLength
    headerBuf.writeUInt16LE(11, 10) // recordLength (1 flag + 10 field)
    headerBuf.write("EID_OMEJIT", 32, "ascii")
    headerBuf[43] = "C".codePointAt(0) ?? 67
    headerBuf[48] = 10
    headerBuf[64] = 0x0d
    const parsed = parseDbfHeader(headerBuf)
    expect(parsed.numRecords).toBe(3)
    expect(parsed.fields).toEqual([
      { name: "EID_OMEJIT", type: "C", length: 10, offset: 1 },
    ])

    const ring: [number, number][] = [
      [0, 0],
      [0, 10],
      [10, 10],
      [10, 0],
      [0, 0],
    ]
    const shpBuf = Buffer.alloc(44 + 4 + ring.length * 16)
    shpBuf.writeInt32LE(5, 0) // Polygon
    shpBuf.writeInt32LE(1, 36) // numParts
    shpBuf.writeInt32LE(ring.length, 40) // numPoints
    shpBuf.writeInt32LE(0, 44) // part 0 start
    for (const [idx, [x, y]] of ring.entries()) {
      shpBuf.writeDoubleLE(x, 48 + idx * 16)
      shpBuf.writeDoubleLE(y, 48 + idx * 16 + 8)
    }

    expect(parseShpPolygonToWkt(shpBuf)).toBe(
      "MULTIPOLYGON(((0 0, 0 10, 10 10, 10 0, 0 0)))"
    )
  })

  it("batches upserts inside executeFailClosedPipelineRun and aborts on >20% drop", async () => {
    const queries: string[] = []
    const mockOkSql: SqlExecutor = async (text) => {
      queries.push(text)

      return []
    }

    const res = await ingestKn155SubdivisionConsentZones(mockOkSql, {
      records: [
        {
          eidOmejit: "1",
          vrstaId: 1,
          virOmejit: null,
          obId: null,
          stAkta: null,
          opisUrl: null,
          veljavnostOd: null,
          veljavnostDo: null,
          datumSpre: null,
          datumObja: null,
          datumZkn: null,
          datumSys: null,
          naslovObc: null,
          geomWkt: "MULTIPOLYGON(((0 0, 1 0, 1 1, 0 0)))",
        },
        {
          eidOmejit: "2",
          vrstaId: 2,
          virOmejit: null,
          obId: null,
          stAkta: null,
          opisUrl: null,
          veljavnostOd: null,
          veljavnostDo: null,
          datumSpre: null,
          datumObja: null,
          datumZkn: null,
          datumSys: null,
          naslovObc: null,
          geomWkt: "MULTIPOLYGON(((0 0, 2 0, 2 2, 0 0)))",
        },
      ],
      datumStanja: "2025-05-13",
      batchSize: 1,
    })

    expect(res.status).toBe("swapped")
    expect(res.rowCount).toBe(2)
    expect(
      queries.filter((q) =>
        q.includes("INSERT INTO cadastre.kn_subdivision_consent_zones")
      )
    ).toHaveLength(2)

    const mockDropSql: SqlExecutor = async (text) => {
      if (text.includes("SELECT row_count FROM cadastre.dataset_snapshot")) {
        return [{ row_count: 100 }] as never
      }

      return []
    }

    const dropRes = await ingestEv361Valuations(mockDropSql, {
      rows: aggregateEv361ParcelUnits(
        [{ eidParcela: "E1", koSifko: 1, parcela: "1", povrsinaM2: 100 }],
        [
          {
            idParcEnota: "PE1",
            eidParcela: "E1",
            idModel: "PPL",
            delezPovrsine: 100,
            raven: "10",
            posplosenaVrednost: 50000,
          },
        ]
      ),
      datumStanja: "2025-01-01",
    })

    expect(dropRes.status).toBe("aborted_drop")
    expect(dropRes.swapped).toBe(false)
    expect(dropRes.prevRowCount).toBe(100)
    expect(dropRes.rowCount).toBe(1)
  })

  it("flushes EV 361 batches eagerly without unbounded accumulation and aggregates in SQL", async () => {
    const flushedSizes: number[] = []
    const flusher = createAsyncBatchFlusher<number>(2, async (batch) => {
      flushedSizes.push(batch.length)
    })
    await flusher.push(1)
    await flusher.push(2)
    await flusher.push(3)
    await flusher.push(4)
    await flusher.push(5)
    await flusher.flush()

    expect(flushedSizes).toEqual([2, 2, 1])
    expect(flusher.totalFlushed()).toBe(5)

    const executed: string[] = []
    const mockStageSql: SqlExecutor = async (text) => {
      executed.push(text)
      if (text.includes("SELECT COUNT(DISTINCT eid_parcela)")) {
        return [{ cnt: 500 }] as never
      }

      return []
    }

    const logs: string[] = []
    const res = await ingestEv361FromStaging(mockStageSql, {
      datumStanja: "2025-01-01",
      logger: {
        info: (msg) => {
          logs.push(msg)
        },
        warn: () => {},
        error: () => {},
      },
      stageData: async () => {
        // Simulated streaming inserts already flushed to staging tables.
      },
    })

    expect(res.status).toBe("swapped")
    expect(res.rowCount).toBe(500)
    expect(logs).toEqual([
      "Starting EV 361 PostgreSQL jsonb_agg swap",
      "Swapped EV 361 valuations from staging",
    ])
    expect(
      executed.some((q) => q.includes("SET LOCAL statement_timeout = 0"))
    ).toBe(true)
    expect(
      executed.some((q) => q.includes("idx_stg_ev361_parc_enota_eid"))
    ).toBe(true)
    expect(
      executed.some((q) =>
        q.includes(
          "ANALYZE cadastre.stg_ev361_parcela, cadastre.stg_ev361_parc_enota"
        )
      )
    ).toBe(true)
    expect(
      executed.some((q) =>
        q.includes("CREATE TABLE IF NOT EXISTS cadastre.stg_ev361_parcela")
      )
    ).toBe(true)
    expect(
      executed.some(
        (q) =>
          q.includes("INSERT INTO cadastre.parcel_valuation_ren") &&
          q.includes("jsonb_agg")
      )
    ).toBe(true)

    const swapOnlyQueries: string[] = []
    let stageCalled = false
    const mockSwapOnlySql: SqlExecutor = async (text) => {
      swapOnlyQueries.push(text)
      if (text.includes("SELECT COUNT(DISTINCT eid_parcela)")) {
        return [{ cnt: 500 }] as never
      }

      return []
    }
    const swapOnlyRes = await ingestEv361FromStaging(mockSwapOnlySql, {
      datumStanja: "2025-01-01",
      swapOnly: true,
      stageData: async () => {
        stageCalled = true
      },
    })
    expect(stageCalled).toBe(false)
    expect(swapOnlyRes.status).toBe("swapped")
    expect(
      swapOnlyQueries.some((q) =>
        q.includes("CREATE TABLE IF NOT EXISTS cadastre.stg_ev361_parcela")
      )
    ).toBe(false)
  })
})
