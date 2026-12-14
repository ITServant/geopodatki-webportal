import { describe, expect, it } from "vitest"

import {
  aspectDegToLabel,
  classifyEvrdTierAndSeverity,
  computeGeometrySha256,
  evaluateProstoriCompleteness,
  guardOpnEupGeometryHashes,
  ingestDeliStavbAndProstori,
  ingestEvrdRnpdProtectionRegimes,
  ingestGursEtnTransactions,
  precomputeGursDmrUrbanTerrain,
} from "../s51-etl-ingest.js"

describe("S51 Worker ETL Ingests", () => {
  it("S51.2.1: classifies eVRD tiers, upserts protection_regime, and handles offline fallback", async () => {
    expect(
      classifyEvrdTierAndSeverity({
        tier: "spomenik drzavnega pomena",
        nameSl: "Mestni trg 1",
      })
    ).toEqual({ tier: "spomenik", severity: "blocking" })

    expect(
      classifyEvrdTierAndSeverity({
        tier: "vplivno obmocje",
        nameSl: "Ljubljana - mestno jedro",
      })
    ).toEqual({ tier: "vplivno_obmocje", severity: "caution" })

    const calls: { text: string; params?: readonly unknown[] }[] = []
    const geoSql = async <T = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[]
    ): Promise<readonly T[]> => {
      calls.push({ text, params })
      if (text.includes("WITH inserted AS")) {
        return [{ count: 3 } as unknown as T]
      }

      return []
    }

    const res = await ingestEvrdRnpdProtectionRegimes({
      geoSql,
      records: [
        {
          externalId: "esd-333",
          source: "ZVKD",
          kind: "kulturna_dediscina",
          tier: "spomenik",
          esdId: "333",
          nameSl: "Ljubljana - Mestno jedro",
          legalRef: "Odlok Ur.l. RS 28/2016",
          severity: "blocking",
          geomGeoJson: {
            type: "Polygon",
            coordinates: [
              [
                [461500, 100500],
                [461600, 100500],
                [461600, 100600],
                [461500, 100600],
                [461500, 100500],
              ],
            ],
          },
        },
      ],
    })

    expect(res).toEqual({
      processed: 1,
      backfilled: 3,
      offlineFallback: false,
    })
    expect(calls[0]?.text).toContain("INSERT INTO cadastre.protection_regime")
    expect(calls.at(-1)?.text).toContain(
      "INSERT INTO cadastre.dataset_snapshot"
    )

    const offline = await ingestEvrdRnpdProtectionRegimes({
      geoSql,
      backfillExisting: false,
      evrdUrl: "http://127.0.0.1:1/unreachable",
      fetchFn: async () => {
        throw new Error("ECONNREFUSED")
      },
    })
    expect(offline).toEqual({
      processed: 0,
      backfilled: 0,
      offlineFallback: true,
    })
  })

  it("S51.2.2: ingests DELI_STAVB + PROSTORI and evaluates completeness", async () => {
    expect(
      evaluateProstoriCompleteness(
        [
          {
            prostorId: "1",
            roomType: "B",
            roomLabelSl: "Dnevna soba",
            areaM2: 28,
          },
          {
            prostorId: "2",
            roomType: "S",
            roomLabelSl: "Spalnica",
            areaM2: 14,
          },
        ],
        42
      )
    ).toEqual({ completeness: "complete", hasLumpedAncillary: false })

    expect(
      evaluateProstoriCompleteness(
        [
          {
            prostorId: "1",
            roomType: "K",
            roomLabelSl: "Stanovanje + klet",
            areaM2: 45,
            isAncillary: true,
          },
          { prostorId: "2", roomType: "S", roomLabelSl: "Soba", areaM2: null },
        ],
        65
      )
    ).toEqual({ completeness: "partial", hasLumpedAncillary: true })

    const calls: { text: string; params?: readonly unknown[] }[] = []
    const geoSql = async <T = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[]
    ): Promise<readonly T[]> => {
      calls.push({ text, params })

      return []
    }

    const res = await ingestDeliStavbAndProstori({
      geoSql,
      units: [
        {
          eid: "1728-452-18",
          koId: 1728,
          stavbaId: 452,
          delStavbeId: 18,
          stavbaEid: "1728-452",
          partType: "stanovanje",
          floor: 6,
          floorLabel: "2. nadstropje",
          areaNetM2: 68.5,
          areaUsableM2: 64,
          hasElevator: true,
          yearBuilt: 1974,
          rooms: [
            {
              prostorId: "p1",
              roomType: "B",
              roomLabelSl: "Dnevna soba",
              areaM2: 30,
            },
            {
              prostorId: "p2",
              roomType: "S",
              roomLabelSl: "Spalnica",
              areaM2: 18,
            },
            {
              prostorId: "p3",
              roomType: "K",
              roomLabelSl: "Kuhinja",
              areaM2: 20.5,
            },
          ],
        },
      ],
    })

    expect(res).toEqual({
      unitsProcessed: 1,
      roomsProcessed: 3,
      offlineFallback: false,
    })
    expect(calls[0]?.text).toContain("INSERT INTO cadastre.deli_stavb")
    expect(calls[1]?.text).toContain("INSERT INTO cadastre.prostori")
  })

  it("S51.2.3: ingests GURS ETN sales & rentals and filters non-market / stale rows", async () => {
    const calls: { text: string; params?: readonly unknown[] }[] = []
    const geoSql = async <T = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[]
    ): Promise<readonly T[]> => {
      calls.push({ text, params })

      return []
    }

    const now = new Date()
    const today = now.toISOString().slice(0, 10)
    const res = await ingestGursEtnTransactions({
      geoSql,
      salesCsvText: [
        "id_posla;trzna_vrednost;en_del;nepovezani;vrsta_nepremicnine;ko_id;leto_izgradnje;neto_povrsina;uporabna_povrsina;pogodbena_cena;datum_sklenitve;centroid_x;centroid_y",
        `tx-sale-1;1;1;1;stanovanje;1728;1974;68;64;256000;${today};462300;100950`,
        `tx-nonmarket;0;1;1;stanovanje;1728;1974;68;64;120000;${today};462300;100950`,
        "tx-old;1;1;1;stanovanje;1728;1974;68;64;150000;2018-01-15;462300;100950",
      ].join("\n"),
      rentalsCsvText: [
        "id_posla;trzna_vrednost;en_del;nepovezani;vrsta_nepremicnine;ko_id;leto_izgradnje;neto_povrsina;uporabna_povrsina;najemnina;datum_sklenitve;centroid_x;centroid_y",
        `tx-rent-1;1;1;1;stanovanje;1728;1974;68;64;1150;${today};462300;100950`,
      ].join("\n"),
    })

    expect(res).toEqual({
      salesProcessed: 1,
      rentalsProcessed: 1,
      filteredOut: 2,
      offlineFallback: false,
    })
    expect(calls[0]?.text).toContain("INSERT INTO cadastre.etn_sales")
    expect(calls[1]?.text).toContain("INSERT INTO cadastre.etn_rentals")
  })

  it("S51.2.4: precomputes GURS DMR urban terrain", async () => {
    expect(aspectDegToLabel(180)).toBe("J")
    expect(aspectDegToLabel(45)).toBe("SV")

    const calls: { text: string; params?: readonly unknown[] }[] = []
    const geoSql = async <T = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[]
    ): Promise<readonly T[]> => {
      calls.push({ text, params })

      return []
    }

    const res = await precomputeGursDmrUrbanTerrain({
      geoSql,
      samples: [
        {
          parcelEid: "9999-101/1",
          elevationM: 294.3,
          slopeDeg: 1.8,
          aspectDeg: 135,
        },
      ],
    })

    expect(res).toEqual({ processed: 1, urbanMunicipalities: 12 })
    expect(calls[0]?.text).toContain("INSERT INTO cadastre.parcel_terrain")
    expect(calls[0]?.params?.[4]).toBe("JV")
  })

  it("S51.2.5: flags OPN EUP zones as needs_review when polygon hash drifts", async () => {
    const unchangedHash = computeGeometrySha256("0106000020D60E0000")
    const calls: { text: string; params?: readonly unknown[] }[] = []
    const geoSql = async <T = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[]
    ): Promise<readonly T[]> => {
      calls.push({ text, params })
      if (text.includes("FROM cadastre.opn_eup_zones")) {
        return [
          {
            id: "00000000-0000-0000-0000-000000000001",
            municipality_code: "061",
            eup_code: "CE-102",
            nrp_code: "SS",
            geom_wkb_hex: "0106000020D60E0000",
            geom_sha256: unchangedHash,
          },
          {
            id: "00000000-0000-0000-0000-000000000002",
            municipality_code: "061",
            eup_code: "CE-105",
            nrp_code: "10530",
            geom_wkb_hex: "0106000020D60E0000NEW",
            geom_sha256: unchangedHash,
          },
        ] as unknown as T[]
      }

      return []
    }

    const res = await guardOpnEupGeometryHashes({
      geoSql,
      municipalityCodes: ["061"],
    })

    expect(res).toEqual({
      checked: 2,
      needsReviewCount: 1,
      driftedZones: [
        { municipalityCode: "061", eupCode: "CE-105", nrpCode: "10530" },
      ],
    })
    const updateCalls = calls.filter((c) =>
      c.text.includes("UPDATE cadastre.opn_eup_zones")
    )
    expect(updateCalls[0]?.params?.[2]).toBe("verified")
    expect(updateCalls[1]?.params?.[2]).toBe("needs_review")
  })
})
