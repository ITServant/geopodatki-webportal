import fs from "node:fs"
import path from "node:path"

import { describe, expect, it } from "vitest"

const UI_ROOT = path.resolve(__dirname, "../../..")

function readUi(relPath: string): string {
  return fs.readFileSync(path.join(UI_ROOT, relPath), "utf8")
}

describe("LegalizacijaWizard autocomplete parity & UX polish", () => {
  const wizard = readUi(
    "src/app/[locale]/(marcom)/legalizacija/_components/LegalizacijaWizard.tsx"
  )

  it("uses /api/search/suggest with stale-response sequence guard and AbortController", () => {
    expect(wizard).toContain("/api/search/suggest?q=")
    expect(wizard).toContain("requestSeqRef")
    expect(wizard).toContain("seq === requestSeqRef.current")
    expect(wizard).toContain("new AbortController()")
    expect(wizard).toContain("controller.abort()")
    expect(wizard).toContain("settledQuery")
  })

  it("keeps address suggestions with koId === null and resolves them via /api/parcels/lookup", () => {
    expect(wizard).not.toMatch(
      /\.filter\(\s*\(item\)\s*=>\s*item\.koId !== null/
    )
    expect(wizard).toContain("/api/parcels/lookup?")
    expect(wizard).toContain('params.set("isHouse", "1")')
    expect(wizard).toContain("unconfirmedHouseMatch")
  })

  it("implements keyboard navigation, mouse/touch selection reliability, and clear states", () => {
    expect(wizard).toContain('role="combobox"')
    expect(wizard).toContain('role="listbox"')
    expect(wizard).toContain('role="option"')
    expect(wizard).toContain("aria-activedescendant")
    expect(wizard).toContain('e.key === "ArrowDown"')
    expect(wizard).toContain('e.key === "ArrowUp"')
    expect(wizard).toContain('e.key === "Enter"')
    expect(wizard).toContain('e.key === "Escape"')
    expect(wizard).toContain("onMouseDown={(e) => {")
    expect(wizard).toContain("e.preventDefault()")
    expect(wizard).toContain("Iščemo naslove in parcele...")
    expect(wizard).toContain("Ni najdenih zadetkov.")
    expect(wizard).toContain("Pridobivamo parcelo za izbrani naslov...")
  })

  it("includes step progress indicator, Spremeni reset, and /analiza bridge CTA", () => {
    expect(wizard).toContain("Korak {step} od {WIZARD_STEPS.length}")
    expect(wizard).toContain("Spremeni")
    expect(wizard).toContain("Celotna analiza in PDF + DXF")
    expect(wizard).toContain("namensko rabo")
    expect(wizard).toContain("varovalne pasove")
    expect(wizard).toContain("infrastrukturo (GJI)")
    expect(wizard).toContain("GURS sloje")
  })
})

describe("GDPR .umami-block coverage", () => {
  it("protects PII containers across Racun, GZ-1C alert, Legalizacija wizard, and Custom Offer", () => {
    expect(
      readUi("src/app/[locale]/(marcom)/racun/_components/RacunClient.tsx")
    ).toContain("umami-block")
    expect(
      readUi(
        "src/app/[locale]/(marcom)/legalizacija/_components/Gz1cAlertForm.tsx"
      )
    ).toContain("umami-block")
    expect(
      readUi(
        "src/app/[locale]/(marcom)/legalizacija/_components/LegalizacijaWizard.tsx"
      )
    ).toContain("umami-block")
    expect(
      readUi(
        "src/app/[locale]/(marcom)/ponudba-po-meri/_components/CustomOfferFormClient.tsx"
      )
    ).toContain("umami-block")
  })
})

describe("Umami funnel events (zero PII)", () => {
  it("wires Legalizacija funnel events without parcelNumber, address, or koId", () => {
    const wizard = readUi(
      "src/app/[locale]/(marcom)/legalizacija/_components/LegalizacijaWizard.tsx"
    )
    expect(wizard).toContain('trackUmamiEvent("legalizacija_wizard_start")')
    expect(wizard).toContain(
      'trackUmamiEvent("legalizacija_address_select", { source: "parcel" })'
    )
    expect(wizard).toContain(
      'trackUmamiEvent("legalizacija_address_select", { source: "address" })'
    )
    expect(wizard).toContain(
      'trackUmamiEvent("legalizacija_wizard_step", { step: nextStep })'
    )
    expect(wizard).toContain('trackUmamiEvent("legalizacija_to_analiza_click")')
    expect(wizard).not.toMatch(
      /trackUmamiEvent\([^)]*(parcelNumber|addressLabel|selectedParcel\.label|koId)/
    )

    const alertForm = readUi(
      "src/app/[locale]/(marcom)/legalizacija/_components/Gz1cAlertForm.tsx"
    )
    expect(alertForm).toContain(
      'trackUmamiEvent("legalizacija_gz1c_alert_error"'
    )
  })

  it("wires MapPortal, Racun, Cenik, Izracun, and Obcine funnel events", () => {
    const mapPortal = readUi(
      "src/app/[locale]/(marcom)/zemljevid/_components/MapPortalClient.tsx"
    )
    expect(mapPortal).toContain('trackUmamiEvent("parcel_selected"')
    expect(mapPortal).toContain("search_source: searchSource")

    const racun = readUi(
      "src/app/[locale]/(marcom)/racun/_components/RacunClient.tsx"
    )
    expect(racun).toContain('"paid_report_download"')
    expect(racun).toContain('{ source: "racun", type: "pdf" }')
    expect(racun).toContain('{ source: "racun", type: "dxf" }')
    expect(racun).toContain('{ source: "racun", type: "gpkg" }')

    const cenik = readUi("src/components/cenik/CenikTabbedView.tsx")
    expect(cenik).toContain('trackUmamiEvent("pricing_plan_click"')
    expect(cenik).toContain("billing_cycle:")

    const izracun = readUi(
      "src/app/[locale]/(marcom)/izracun/_components/IzracunClient.tsx"
    )
    expect(izracun).toContain('trackUmamiEvent("calculator_complete"')

    const obcineDir = readUi("src/components/obcine/ObcineDirectoryClient.tsx")
    expect(obcineDir).toContain('trackUmamiEvent("obcina_directory_search"')
    expect(obcineDir).toContain("has_results: totalMatches > 0")
    expect(obcineDir).not.toMatch(/trackUmamiEvent\([^)]*query/)

    const obcinaCta = readUi("src/components/obcine/ObcinaCtaLink.tsx")
    expect(obcinaCta).toContain(
      'trackUmamiEvent("obcina_cta_click", { slug, target })'
    )

    const obcinaPage = readUi(
      "src/app/[locale]/(marcom)/obcine/[slug]/page.tsx"
    )
    expect(obcinaPage).toContain("<ObcinaCtaLink")
  })
})
