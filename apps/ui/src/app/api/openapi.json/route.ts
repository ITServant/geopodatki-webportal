import { B2B_QUOTA_TIERS, NON_VAT_PRICE_LABEL } from "@itservant/mod-ops"
import { NextResponse } from "next/server"

export async function GET() {
  return NextResponse.json({
    openapi: "3.1.0",
    info: {
      title: "geopodatki.si B2B & Parcel API",
      version: "1.0.0",
      description: `Programski dostop do katastrskih povzetkov, analiz in izvozov DXF/GPKG (EPSG:3794). ${NON_VAT_PRICE_LABEL}`,
    },
    servers: [{ url: "https://geopodatki.si" }],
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
              schema: { type: "string" },
            },
          ],
          responses: {
            "200": { description: "Seznam predlogov parcel" },
          },
        },
      },
      "/api/search/criteria": {
        get: {
          summary: "Večkriterijsko iskanje parcel",
          responses: {
            "200": { description: "Filtrirani rezultati parcel" },
          },
        },
      },
      "/api/checkout": {
        post: {
          summary: "Ustvari naročilo (kartica ali UPN nakazilo)",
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
