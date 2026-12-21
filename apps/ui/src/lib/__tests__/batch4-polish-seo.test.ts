import {
  BUSINESS_RATE_CARD,
  CONSUMER_RATE_CARD,
  CREDIT_PACK_RATE_CARD,
  renderEmailTemplate,
} from "@itservant/mod-ops"
import { describe, expect, it } from "vitest"

import {
  buildAnalizaDxf,
  transliterateDxfAscii,
} from "@/lib/analiza-cad-export"
import { buildBrandedMagicLinkEmail } from "@/lib/auth-email"

describe("Batch 4 — Polish, DXF Encoding, /cenik, Emails & SEO/GEO", () => {
  describe("#18 DXF Slovenian diacritics safety", () => {
    it("transliterates Slovenian diacritics to clean ASCII", () => {
      expect(transliterateDxfAscii("ZGORNJA ŠIŠKA")).toBe("ZGORNJA SISKA")
      expect(transliterateDxfAscii("Občina Črnomelj · Žalec")).toBe(
        "Obcina Crnomelj   Zalec"
      )
      expect(transliterateDxfAscii("čČšŠžŽćĆđĐ")).toBe("cCsSzZcCdD")
    })

    it("writes $DWGCODEPAGE ANSI_1252 and no raw Slovenian mojibake characters", () => {
      const dxf = buildAnalizaDxf(
        {
          eid: "EID-1",
          koId: 1723,
          koName: "ZGORNJA ŠIŠKA",
          parcelNumber: "123/4",
          municipality: "Ljubljana — občina",
          areaOfficialM2: 500,
          boundaryStatus: "UREJENA",
          centroidD96X: 461000,
          centroidD96Y: 101000,
          parcelRingD96: [
            [460990, 100990],
            [461010, 100990],
            [461010, 101010],
            [460990, 101010],
          ],
          buildingRingsD96: [],
          linkedParcels: [],
        } as unknown as Parameters<typeof buildAnalizaDxf>[0],
        {
          parcel: {
            koId: 1723,
            koName: "ZGORNJA ŠIŠKA",
            parcelNumber: "123/4",
            municipality: "Ljubljana — občina",
            areaOfficialM2: 500,
          },
          utilities: [
            {
              kind: "vodovod",
              nearestDistanceM: 4.2,
              operator: "JP VOKA SNAGA Črnuče",
            },
          ],
        } as unknown as Parameters<typeof buildAnalizaDxf>[1],
        100
      )

      expect(dxf).toContain("$DWGCODEPAGE\n3\nANSI_1252")
      expect(dxf).toContain("ZGORNJA SISKA")
      expect(dxf).toContain("Obcina: Ljubljana   obcina")
      expect(dxf).toContain("Crnuce")
      expect(dxf).not.toMatch(/[čČšŠžŽćĆđĐ]/)
    })
  })

  describe("#19 & #21 /cenik copy and B2B formatting", () => {
    it("14,90 € pdf_report does NOT claim verbatim OPN citations", () => {
      const pdfReport = CONSUMER_RATE_CARD.find((p) => p.sku === "pdf_report")
      expect(pdfReport).toBeDefined()
      expect(pdfReport?.amountEur).toBe(14.9)
      for (const feat of pdfReport?.featuresSl ?? []) {
        expect(feat.toLowerCase()).not.toContain("pravila opn s citati")
      }
    })

    it("formats B2B API quotas with dot thousands separators", () => {
      const pro = BUSINESS_RATE_CARD.find((p) => p.sku === "b2b_pro_monthly")
      const proPlus = BUSINESS_RATE_CARD.find(
        (p) => p.sku === "b2b_pro_plus_monthly"
      )
      const studio = BUSINESS_RATE_CARD.find(
        (p) => p.sku === "b2b_studio_monthly"
      )

      expect(pro?.featuresSl.join(" ")).toContain("1.000 zahtev/mes")
      expect(proPlus?.featuresSl.join(" ")).toContain("5.000 zahtev/mes")
      expect(studio?.featuresSl.join(" ")).toContain("20.000 zahtev/mes")
    })

    it("includes 20,50 € savings line on 5× Celoten paket (79,00 €)", () => {
      const pack5 = CREDIT_PACK_RATE_CARD.find((p) => p.sku === "pack_5")
      expect(pack5?.amountEur).toBe(79)
      expect(pack5?.featuresSl.join(" ")).toContain("20,50 €")
    })
  })

  describe("#10 Magic Link email branding", () => {
    it("includes geopodatki.si and ECO-VIVO d.o.o. branding without (/racun) leak", () => {
      const email = buildBrandedMagicLinkEmail(
        "https://geopodatki.si/api/auth/magic-link/verify?token=abc"
      )
      expect(email.subject).toContain("geopodatki.si")
      expect(email.html).toContain("geopodatki.si")
      expect(email.html).toContain("ECO-VIVO d.o.o.")
      expect(email.text).toContain("ECO-VIVO d.o.o.")
      expect(email.html).not.toContain("(/racun)")
      expect(email.text).not.toContain("(/racun)")
    })
  })

  describe("§4.3 B2C order confirmation email", () => {
    it("restates the ZVPot-1 Art. 135 waiver sentence in both text and html", () => {
      const rendered = renderEmailTemplate({
        template: "order_confirmed_b2c",
        orderId: "ord-12345678",
        amountEurCents: 1990,
        parcelLabel: "k.o. 1723, parcela 123/4",
      })
      expect(rendered.text).toContain("135. člen ZVPot-1")
      expect(rendered.text).toContain("izgubite pravico do odstopa od pogodbe")
      expect(rendered.html).toContain("135. člen ZVPot-1")
      expect(rendered.html).toContain("izgubite pravico do odstopa od pogodbe")
    })
  })
})
