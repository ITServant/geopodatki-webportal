import { B2B_QUOTA_TIERS, NON_VAT_PRICE_LABEL } from "@itservant/mod-ops"
import { NextResponse } from "next/server"

export async function GET() {
  return NextResponse.json({
    openapi: "3.1.0",
    info: {
      title: "geopodatki.si B2B in Parcel API",
      version: "1.0.0",
      description: `Programski dostop do katastrskih povzetkov, analiz in izvozov DXF/GPKG (EPSG:3794). ${NON_VAT_PRICE_LABEL}`,
    },
    servers: [{ url: "https://geopodatki.si" }],
    components: {
      securitySchemes: {
        ApiKeyAuth: {
          type: "apiKey",
          in: "header",
          name: "x-api-key",
          description: "Omejeni B2B API ključ, ustvarjen v razdelku Moj račun.",
        },
      },
    },
    security: [{ ApiKeyAuth: [] }],
    "x-quotas": B2B_QUOTA_TIERS,
    paths: {
      "/api/search/suggest": {
        get: {
          summary: "Iskanje parcel, k.o. in naslovov",
          parameters: [
            {
              name: "q",
              in: "query",
              required: true,
              schema: { type: "string", minLength: 2 },
            },
            {
              name: "limit",
              in: "query",
              required: false,
              schema: { type: "integer", minimum: 1, maximum: 20 },
            },
          ],
          responses: {
            "200": { description: "Seznam predlogov parcel in naslovov" },
            "429": { description: "Presežena omejitev hitrosti zahtevkov" },
          },
        },
      },
      "/api/search/criteria": {
        get: {
          summary: "Večkriterijsko iskanje parcel",
          parameters: [
            { name: "location", in: "query", schema: { type: "string" } },
            { name: "nrp", in: "query", schema: { type: "string" } },
            { name: "minArea", in: "query", schema: { type: "number" } },
            { name: "maxArea", in: "query", schema: { type: "number" } },
            { name: "meja", in: "query", schema: { type: "string" } },
          ],
          responses: {
            "200": { description: "Filtrirani rezultati parcel" },
            "429": { description: "Presežena omejitev hitrosti zahtevkov" },
          },
        },
      },
      "/api/parcels/lookup": {
        get: {
          summary:
            "Strukturirani podatki o parceli (površina, urejenost meje, NRP in status OPN)",
          parameters: [
            {
              name: "ko",
              in: "query",
              required: false,
              schema: { type: "integer", minimum: 1 },
              description: "Številka katastrske občine",
            },
            {
              name: "st",
              in: "query",
              required: false,
              schema: { type: "string" },
              description: "Parcelna številka (npr. 142/3)",
            },
            {
              name: "eid",
              in: "query",
              required: false,
              schema: { type: "string" },
              description: "Enolični identifikator parcele (GURS EID)",
            },
          ],
          responses: {
            "200": { description: "Podatki parcele" },
            "400": { description: "Neveljaven parameter ko, st ali eid" },
            "401": { description: "Neveljaven ali preklican x-api-key" },
            "403": { description: "Manjkajoča aktivna naročnina ali licenca" },
            "404": { description: "Parcela ni bila najdena" },
            "429": {
              description:
                "Presežena mesečna kvota, minutna omejitev ali omejitev sočasnih zahtevkov",
            },
          },
        },
      },
      "/api/legalizacija/precheck": {
        get: {
          summary:
            "Brezplačno predpreverjanje zemljišča za legalizacijo (GZ-1 / GZ-1B / GZ-1C)",
          parameters: [
            {
              name: "ko",
              in: "query",
              required: true,
              schema: { type: "integer", minimum: 1 },
            },
            {
              name: "st",
              in: "query",
              required: true,
              schema: { type: "string" },
            },
          ],
          responses: {
            "200": {
              description:
                "Status vpisa stavb, verjetni mnenjedajalci in priporočeni koraki",
            },
            "400": { description: "Neveljaven parameter ko ali st" },
            "404": { description: "Parcela ni bila najdena" },
            "429": { description: "Presežena omejitev hitrosti zahtevkov" },
          },
        },
      },
    },
  })
}
