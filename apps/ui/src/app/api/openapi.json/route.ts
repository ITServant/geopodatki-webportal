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
      "/api/parcels/{eid}": {
        get: {
          summary:
            "Strukturirani podatki o parceli, površini, urejenosti meje in NRP",
          parameters: [
            {
              name: "eid",
              in: "path",
              required: true,
              schema: { type: "string" },
            },
          ],
          responses: {
            "200": { description: "Podatki parcele (ParcelSummaryV1)" },
            "401": { description: "Manjkajoč ali neveljaven x-api-key" },
            "403": { description: "Manjkajoč obseg parcels:read" },
            "404": { description: "Parcela ni bila najdena" },
          },
        },
      },
      "/api/exports": {
        post: {
          summary:
            "Sproži pripravo plačljivega Poročila (PDF) ali geodetskega izvoza (DXF/GPKG)",
          responses: {
            "202": { description: "Izvoz je v čakalni vrsti" },
            "400": { description: "Neveljaven parameter eid ali format" },
            "401": { description: "Manjkajoč ali neveljaven x-api-key" },
            "403": {
              description: "Manjkajoč obseg ali presežena mesečna kvota",
            },
            "429": { description: "Presežena omejitev hitrosti zahtevkov" },
          },
        },
      },
      "/api/exports/{id}": {
        get: {
          summary:
            "Preverjanje statusa priprave in prenos PDF/DXF/GPKG datoteke",
          parameters: [
            {
              name: "id",
              in: "path",
              required: true,
              schema: { type: "string" },
            },
          ],
          responses: {
            "200": {
              description: "Status izvoza in podpisana povezava za prenos",
            },
            "401": { description: "Manjkajoč ali neveljaven x-api-key" },
            "404": { description: "Izvoz ni bil najden" },
          },
        },
      },
      "/api/checkout": {
        post: {
          summary: "Ustvari naročilo (kartica ali SEPA nakazilo)",
          responses: {
            "200": { description: "Podatki naročila" },
          },
        },
      },
      "/api/crm/leads": {
        post: {
          summary: "Oddaja povpraševanja strokovnemu partnerju (brez GURS PII)",
          responses: {
            "201": { description: "Povpraševanje zabeleženo" },
          },
        },
      },
    },
  })
}
