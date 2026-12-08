import { describe, expect, it, vi } from "vitest"

import { fetchDecreePlainText } from "../../../../scripts/ingest-opn-12-decrees.mjs"
import { OPN_12_MESTNE_OBCINE } from "../../../../scripts/lib/opn-12-catalog.mjs"
import { splitDecreeIntoArticles } from "../../../../scripts/lib/opn-decree-parser.mjs"
import { resolveDeepOpnForParcel } from "../opn/deep-opn-resolver.js"

const SAMPLE_DECREE = `
42. člen (Faktor zazidanosti in izrabe v SSse)
(1) Na območjih namenske rabe SSse v enoti BE-112 največji faktor zazidanosti (FZ) znaša 0,40, faktor izrabe (FI) pa 1,20.
(2) Največja dovoljena etažnost je P+2+M, najmanjši odmik od parcelne meje pa je 4,0 m.
43. člen (Parkiranje)
(1) Za stanovanjske stavbe je potrebno zagotoviti najmanj 2 PM na stanovanje.
`

describe("Sprint S35 12-city OPN ingestion & Deep OPN resolver", () => {
  it("covers all 12 mestne obcine with verified codes and source URLs", () => {
    expect(OPN_12_MESTNE_OBCINE).toHaveLength(12)
    const codes = OPN_12_MESTNE_OBCINE.map((c) => c.code)
    expect(codes).toEqual([
      "061",
      "070",
      "011",
      "052",
      "050",
      "085",
      "133",
      "084",
      "054",
      "096",
      "080",
      "112",
    ])
    for (const c of OPN_12_MESTNE_OBCINE) {
      expect(c.uradniListRef.length).toBeGreaterThan(5)
      expect(c.sourceUrl).toMatch(/^https:\/\//)
    }
  })

  it("deterministically splits decree articles, preserves verbatim_text, and extracts parameters", () => {
    const articles = splitDecreeIntoArticles(SAMPLE_DECREE)
    expect(articles).toHaveLength(3)

    const first = articles[0]!
    expect(first.articleNo).toBe("42. člen")
    expect(first.paragraphNo).toBe("1")
    expect(first.citationLocator).toBe("42. člen, 1. odst.")
    expect(first.nrpCode).toBe("SSse")
    expect(first.eupCode).toBe("BE-112")
    expect(first.topic).toBe("fz_fi")
    expect(first.verbatimText).toBe(
      "(1) Na območjih namenske rabe SSse v enoti BE-112 največji faktor zazidanosti (FZ) znaša 0,40, faktor izrabe (FI) pa 1,20."
    )
    expect(first.parameters).toEqual({ max_fz: 0.4, max_fi: 1.2 })

    const second = articles[1]!
    expect(second.topic).toBe("visina_etaznost")
    expect(second.parameters).toEqual({
      max_floors: "P+2+M",
      min_setback_m: 4,
    })

    const third = articles[2]!
    expect(third.topic).toBe("parkiranje")
    expect(third.parameters).toEqual({ parking_norm: "2 PM na stanovanje" })
  })

  it("resolves hasDeepOpnCoverage = true across all 12 mestne obcine", async () => {
    const parsedArticles = splitDecreeIntoArticles(SAMPLE_DECREE)

    for (const city of OPN_12_MESTNE_OBCINE) {
      const mockGeoSql = {
        query: async <T = Record<string, unknown>>(text: string) => {
          if (text.includes("FROM cadastre.opn_eup_zones")) {
            return {
              rows: [
                {
                  municipality_code: city.code,
                  municipality_name: city.name,
                  is_city_municipality: true,
                  eup_code: "BE-112",
                  eup_name: `${city.shortName} center`,
                  nrp_code: "SSse",
                  opn_act_ref: city.opnActRef,
                  uradni_list_ref: city.uradniListRef,
                  source_url: city.sourceUrl,
                },
              ] as T[],
            }
          }
          if (text.includes("FROM cadastre.opn_decree_articles")) {
            return {
              rows: parsedArticles.map((a, idx) => ({
                id: `${city.code}-${String(idx)}`,
                municipality_code: city.code,
                eup_code: a.eupCode,
                nrp_code: a.nrpCode,
                article_no: a.articleNo,
                paragraph_no: a.paragraphNo,
                topic: a.topic,
                title_sl: a.titleSl,
                verbatim_text: a.verbatimText,
                parameters_json: a.parameters,
                citation_locator: a.citationLocator,
                uradni_list_ref: city.uradniListRef,
                source_url: city.sourceUrl,
                confidence: "verbatim",
              })) as T[],
            }
          }

          return { rows: [] as T[] }
        },
      }

      const res = await resolveDeepOpnForParcel({
        geoSql: mockGeoSql,
        municipality: city.name,
        centroidD96TM: [
          (city.bbox3794[0]! + city.bbox3794[2]!) / 2,
          (city.bbox3794[1]! + city.bbox3794[3]!) / 2,
        ],
        nrpCodes: ["SSse"],
      })

      expect(res.isCityMunicipality).toBe(true)
      expect(res.hasDeepOpnCoverage).toBe(true)
      expect(res.municipalityCode).toBe(city.code)
      expect(res.decreeArticles.length).toBeGreaterThanOrEqual(3)
      expect(res.decreeArticles[0]?.confidence).toBe("verbatim")
    }
  })

  it("fetches and parses non-empty verbatim articles for all 12 mestne obcine from fixture responses", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = String(input)
        if (url.includes("pisrs.si/api/rezultat/zbirka/id/")) {
          return Response.json(
            {
              data: {
                datoteke: [{ npbVerzija: { id: 99001 } }],
                virPovezaveOblike: null,
              },
            },
            {
              status: 200,
              headers: { "content-type": "application/json" },
            }
          )
        }
        if (
          url.includes(
            "pisrs.si/api/rezultat/neuradno-precisceno-besedilo/99001/details"
          )
        ) {
          return Response.json(
            {
              data: {
                besedilo: [
                  { id: 1, vsebina: "<p>42. člen (Faktor zazidanosti)</p>" },
                  {
                    id: 2,
                    vsebina:
                      "<p>(1) Na območju SSse v enoti BE-112 je FZ največ 0,40.</p>",
                  },
                ],
              },
            },
            {
              status: 200,
              headers: { "content-type": "application/json" },
            }
          )
        }

        return new Response(
          `<html><body><p>42. člen (Faktor zazidanosti)</p><p>(1) Na območju SSse v enoti BE-112 je FZ največ 0,40.</p></body></html>`,
          {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          }
        )
      })

    try {
      for (const city of OPN_12_MESTNE_OBCINE) {
        const targetUrl =
          city.sourceUrl.toLowerCase().endsWith(".pdf") ||
          city.sourceUrl.includes("/mma/upb1/")
            ? "https://example.invalid/mock-decree.html"
            : city.sourceUrl
        const plain = await fetchDecreePlainText(targetUrl)
        const parsed = splitDecreeIntoArticles(plain)
        expect(parsed.length).toBeGreaterThanOrEqual(1)
        expect(parsed[0]?.articleNo).toBe("42. člen")
        expect(parsed[0]?.parameters).toEqual({ max_fz: 0.4 })
      }
    } finally {
      fetchMock.mockRestore()
    }
  })
})
