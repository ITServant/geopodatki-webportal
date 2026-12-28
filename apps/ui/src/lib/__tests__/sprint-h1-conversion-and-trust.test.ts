import { buildDatasetProvenanceEntry } from "@itservant/mod-cadastre"
import { CONSUMER_RATE_CARD } from "@itservant/mod-ops"
import { describe, expect, it } from "vitest"

import {
  getVisibleMainUnlockOptions,
  resolvePreferredSku,
} from "@/app/[locale]/(marcom)/analiza/[ko]/[st]/_components/AnalizaUnlockClient"
import { GZ1C_LEGISLATIVE_STATUS_NOTICE_SL } from "@/lib/gz1c-notice"
import { formatRegisterAsOfFooterSl } from "@/lib/register-provenance"

const BASE_OPTIONS = [
  {
    sku: "pdf_report",
    title: "Poročilo o nepremičnini",
    price: 14.9,
    desc: "PDF",
  },
  {
    sku: "bundle_pdf_dxf",
    title: "Celoten paket",
    price: 19.9,
    desc: "PDF + DXF + GPKG",
  },
  {
    sku: "dxf_only",
    title: "CAD paket",
    price: 9.9,
    desc: "DXF + GPKG",
  },
]

describe("Sprint H1: paywall hierarchy, real as_of provenance & GZ-1C notice", () => {
  it("hides disabled bundle_deep_opn on non-mestna municipalities (2 cards)", () => {
    const visible = getVisibleMainUnlockOptions([
      ...BASE_OPTIONS,
      {
        sku: "bundle_deep_opn",
        title: "Celoten paket z globinskim OPN",
        price: 39.9,
        desc: "OPN",
        disabled: true,
        unavailableReason: "Ni na voljo",
      },
    ])

    expect(visible.map((o) => o.sku)).toEqual(["pdf_report", "bundle_pdf_dxf"])
    expect(visible).toHaveLength(2)
  })

  it("keeps enabled bundle_deep_opn visible when OPN is available (3 cards)", () => {
    const visible = getVisibleMainUnlockOptions([
      ...BASE_OPTIONS,
      {
        sku: "bundle_deep_opn",
        title: "Celoten paket z globinskim OPN",
        price: 39.9,
        desc: "OPN",
        disabled: false,
      },
    ])

    expect(visible.map((o) => o.sku)).toEqual([
      "pdf_report",
      "bundle_pdf_dxf",
      "bundle_deep_opn",
    ])
    expect(visible).toHaveLength(3)
  })

  it("default-selects bundle_pdf_dxf aligned with catalog highlightBadgeSl", () => {
    const catalogBundle = CONSUMER_RATE_CARD.find(
      (item) => item.sku === "bundle_pdf_dxf"
    )
    expect(catalogBundle?.highlighted).toBe(true)
    expect(catalogBundle?.highlightBadgeSl).toBe(
      "Najpogostejša izbira · Prihranite 4,90 €"
    )

    expect(resolvePreferredSku(undefined, BASE_OPTIONS)).toBe("bundle_pdf_dxf")
    expect(
      resolvePreferredSku("bundle_deep_opn", [
        ...BASE_OPTIONS,
        {
          sku: "bundle_deep_opn",
          title: "OPN",
          price: 39.9,
          desc: "OPN",
          disabled: true,
        },
      ])
    ).toBe("bundle_pdf_dxf")
    expect(resolvePreferredSku("pdf_report", BASE_OPTIONS)).toBe("pdf_report")
  })

  it("formats real register as_of dates and falls back to 'ni podatka' (never today)", () => {
    const refDate = new Date("2026-12-25T10:00:00Z")
    const footer = formatRegisterAsOfFooterSl({
      GURS_KN_PARCELE: buildDatasetProvenanceEntry(
        { source: "GURS KN", as_of: "2026-11-10", cadence_days: 30 },
        refDate
      ),
      MNVP_OPN_NRP: buildDatasetProvenanceEntry(
        { source: "MNVP OPN", as_of: "2026-10-05", cadence_days: 90 },
        refDate
      ),
    })

    expect(footer).toContain("GURS KN: 10. 11. 2026")
    expect(footer).toContain("MNVP OPN: 05. 10. 2026")
    expect(footer).toContain("ETN: ni podatka")
    expect(footer).toContain("DRSV: ni podatka")
    expect(footer).toContain("ARSO: ni podatka")
    expect(footer).toContain("ZVKD: ni podatka")
    expect(footer).not.toContain("25. 12. 2026")
  })

  it("renders strictly accurate dated GZ-1C legislative notice without overriding GZ-1B", () => {
    expect(GZ1C_LEGISLATIVE_STATUS_NOTICE_SL).toContain("22. 12. 2026")
    expect(GZ1C_LEGISLATIVE_STATUS_NOTICE_SL).toContain("GZ-1C")
    expect(GZ1C_LEGISLATIVE_STATUS_NOTICE_SL).toContain(
      "Novela še čaka na objavo v Uradnem listu RS"
    )
    expect(GZ1C_LEGISLATIVE_STATUS_NOTICE_SL).toContain(
      "veljajo pravila GZ-1 / GZ-1B (rok 31. 12. 2030)"
    )
    expect(GZ1C_LEGISLATIVE_STATUS_NOTICE_SL).not.toMatch(/€\/m²/)
  })
})
