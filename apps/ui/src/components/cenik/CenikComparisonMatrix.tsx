"use client"

import { ENTITLEMENT_MATRIX } from "@itservant/mod-ops"
import { Check, ChevronDown } from "lucide-react"

import { formatIntSI } from "@/lib/format-si"

export type MatrixCellValue =
  | { readonly kind: "included"; readonly label?: string }
  | { readonly kind: "excluded" }
  | { readonly kind: "text"; readonly label: string }

export interface MatrixRow {
  readonly id: string
  readonly label: string
  readonly note?: string
  readonly spanNote?: string
  readonly cells: readonly MatrixCellValue[]
}

export interface MatrixSection {
  readonly id: string
  readonly title: string
  readonly rows: readonly MatrixRow[]
}

export interface MatrixColumn {
  readonly id: string
  readonly label: string
  readonly sublabel: string
}

const YES: MatrixCellValue = { kind: "included" }
const NO: MatrixCellValue = { kind: "excluded" }
const yes = (label: string): MatrixCellValue => ({ kind: "included", label })
const text = (label: string): MatrixCellValue => ({ kind: "text", label })

export const CONSUMER_MATRIX_COLUMNS: readonly MatrixColumn[] = [
  { id: "summary_free", label: "Osnovni", sublabel: "0 €" },
  { id: "pdf_report", label: "Poročilo", sublabel: "14,90 €" },
  { id: "pdf_report_investor", label: "Najemni donos", sublabel: "19,90 €" },
  {
    id: "bundle_pdf_dxf",
    label: "Poročilo + DXF + GPKG",
    sublabel: "19,90 €",
  },
  { id: "bundle_deep_opn", label: "Globinski OPN", sublabel: "39,90 €" },
]

export const CONSUMER_MATRIX_SECTIONS: readonly MatrixSection[] = [
  {
    id: "kataster",
    title: "Kataster in vrednotenje",
    rows: [
      {
        id: "kn_core",
        label: "GURS KN (parcele, meje, stavbe)",
        cells: [yes("Osnovni povzetek"), YES, YES, YES, YES],
      },
      {
        id: "kn_155_156_124",
        label: "KN 155 / 156 / 124 (parcelna zgodovina in statusi)",
        cells: [yes("Osnovni povzetek"), YES, YES, YES, YES],
      },
      {
        id: "ev_361",
        label: "GURS EV 361 (zemljišče in stavbe ločeno)",
        cells: [NO, YES, YES, YES, YES],
      },
      {
        id: "emv_128",
        label: "GURS EMV 128 (modeli vrednotenja, ref. 1. 1. 2025)",
        cells: [NO, YES, YES, YES, YES],
      },
    ],
  },
  {
    id: "tveganja",
    title: "Tveganja in varstveni režimi",
    rows: [
      {
        id: "drsv",
        label: "DRSV poplavna nevarnost in vodovarstvena območja (VVO)",
        cells: [yes("Osnovni povzetek"), YES, YES, YES, YES],
      },
      {
        id: "geozs",
        label: "GeoZS plazovi in erozijska območja",
        cells: [yes("Osnovni povzetek"), YES, YES, YES, YES],
      },
      {
        id: "arso",
        label: "ARSO potresna nevarnost in varstvo narave",
        cells: [yes("Osnovni povzetek"), YES, YES, YES, YES],
      },
      {
        id: "zvkds",
        label: "ZVKDS / eVRD kulturna dediščina",
        cells: [yes("Osnovni povzetek"), YES, YES, YES, YES],
      },
      {
        id: "zkgji",
        label: "ZKGJI gospodarska javna infrastruktura",
        cells: [NO, YES, YES, YES, YES],
      },
      {
        id: "zces2",
        label: "ZCes-2 cestni varovalni pasovi",
        cells: [NO, YES, YES, YES, YES],
      },
      {
        id: "predkupne",
        label: "Zakonite predkupne pravice (212 občin)",
        cells: [NO, YES, YES, YES, YES],
      },
      {
        id: "mope_eiz",
        label: "MOPE EIz (energetske izkaznice)",
        cells: [
          NO,
          text("V pripravi / ob uvozu"),
          text("V pripravi / ob uvozu"),
          text("V pripravi / ob uvozu"),
          text("V pripravi / ob uvozu"),
        ],
      },
    ],
  },
  {
    id: "prostorski_akti",
    title: "Prostorski akti",
    rows: [
      {
        id: "nrp",
        label: "OPN / EUP: namenska raba prostora (NRP %)",
        cells: [yes("Osnovni povzetek"), YES, YES, YES, YES],
      },
      {
        id: "opn_articles",
        label: "Dobesedni členi in preglednice odloka",
        note: "12 mestnih občin z digitaliziranimi določili EUP",
        cells: [NO, NO, NO, NO, yes("Do 8 členov")],
      },
      {
        id: "fz_fi",
        label: "Obstoječi FZ in faktor izrabe (FI)",
        cells: [yes("Obstoječi FZ"), YES, YES, YES, YES],
      },
    ],
  },
  {
    id: "trg_donosnost",
    title: "Trg in donosnost",
    rows: [
      {
        id: "etn_sales",
        label: "GURS ETN realizirane prodaje",
        cells: [NO, YES, YES, YES, YES],
      },
      {
        id: "etn_yield",
        label: "ETN najemni donos in doba vračila",
        cells: [NO, NO, yes("Samo STANOVANJE"), NO, NO],
      },
    ],
  },
  {
    id: "izvozi_podpora",
    title: "Izvozi, CAD/GIS in podpora",
    rows: [
      {
        id: "pdf_v4",
        label: "PDF v4 z žigom virov in datumom stanja",
        cells: [yes("1 stran povzetek"), YES, YES, YES, YES],
      },
      {
        id: "cad_gis",
        label: "AutoCAD R2018 DXF + GPKG (EPSG:3794, 100 m kontekst)",
        cells: [NO, NO, NO, YES, YES],
      },
      {
        id: "monthly_quota",
        label: "Mesečna kvota poročil",
        cells: [
          text("Brez omejitve (splet)"),
          text("Enkratno"),
          text("Enkratno"),
          text("Enkratno"),
          text("Enkratno"),
        ],
      },
      {
        id: "rest_api",
        label: "REST API dostop",
        spanNote: "Na voljo v zavihku Podjetja",
        cells: [NO, NO, NO, NO, NO],
      },
      {
        id: "seats_b2g",
        label: "Ekipni sedeži / UJP B2G e-Račun",
        spanNote: "Na voljo v zavihku Podjetja",
        cells: [NO, NO, NO, NO, NO],
      },
    ],
  },
]

export const BUSINESS_MATRIX_COLUMNS: readonly MatrixColumn[] = [
  { id: "pro", label: "Pro", sublabel: "49 €/mes" },
  { id: "pro_plus", label: "Pro+", sublabel: "99 €/mes" },
  { id: "studio", label: "Studio", sublabel: "199 €/mes" },
  { id: "enterprise", label: "Ponudba po meri", sublabel: "Letna licenca" },
]

export const BUSINESS_MATRIX_SECTIONS: readonly MatrixSection[] = [
  {
    id: "kataster",
    title: "Kataster in vrednotenje",
    rows: [
      {
        id: "kn_core",
        label: "GURS KN (parcele, meje, stavbe)",
        cells: [YES, YES, YES, YES],
      },
      {
        id: "kn_155_156_124",
        label: "KN 155 / 156 / 124 (parcelna zgodovina in statusi)",
        cells: [YES, YES, YES, YES],
      },
      {
        id: "ev_361",
        label: "GURS EV 361 (zemljišče in stavbe ločeno)",
        cells: [YES, YES, YES, YES],
      },
      {
        id: "emv_128",
        label: "GURS EMV 128 (modeli vrednotenja, ref. 1. 1. 2025)",
        cells: [YES, YES, YES, YES],
      },
    ],
  },
  {
    id: "tveganja",
    title: "Tveganja in varstveni režimi",
    rows: [
      {
        id: "drsv",
        label: "DRSV poplavna nevarnost in vodovarstvena območja (VVO)",
        cells: [YES, YES, YES, YES],
      },
      {
        id: "geozs",
        label: "GeoZS plazovi in erozijska območja",
        cells: [YES, YES, YES, YES],
      },
      {
        id: "arso",
        label: "ARSO potresna nevarnost in varstvo narave",
        cells: [YES, YES, YES, YES],
      },
      {
        id: "zvkds",
        label: "ZVKDS / eVRD kulturna dediščina",
        cells: [YES, YES, YES, YES],
      },
      {
        id: "zkgji",
        label: "ZKGJI gospodarska javna infrastruktura",
        cells: [YES, YES, YES, YES],
      },
      {
        id: "zces2",
        label: "ZCes-2 cestni varovalni pasovi",
        cells: [YES, YES, YES, YES],
      },
      {
        id: "predkupne",
        label: "Zakonite predkupne pravice (212 občin)",
        cells: [YES, YES, YES, YES],
      },
      {
        id: "mope_eiz",
        label: "MOPE EIz (energetske izkaznice)",
        cells: [
          text("V pripravi / ob uvozu"),
          text("V pripravi / ob uvozu"),
          text("V pripravi / ob uvozu"),
          text("V pripravi / ob uvozu"),
        ],
      },
    ],
  },
  {
    id: "prostorski_akti",
    title: "Prostorski akti",
    rows: [
      {
        id: "nrp",
        label: "OPN / EUP: namenska raba prostora (NRP %)",
        cells: [YES, YES, YES, YES],
      },
      {
        id: "opn_articles",
        label: "Dobesedni členi in preglednice odloka",
        note: "12 mestnih občin z digitaliziranimi določili EUP",
        cells: [NO, YES, YES, YES],
      },
      {
        id: "fz_fi",
        label: "Obstoječi FZ in faktor izrabe (FI)",
        cells: [YES, YES, YES, YES],
      },
    ],
  },
  {
    id: "trg_donosnost",
    title: "Trg in donosnost",
    rows: [
      {
        id: "etn_sales",
        label: "GURS ETN realizirane prodaje",
        cells: [YES, YES, YES, YES],
      },
      {
        id: "etn_yield",
        label: "ETN najemni donos in doba vračila",
        cells: [
          yes("Samo STANOVANJE"),
          yes("Samo STANOVANJE"),
          yes("Samo STANOVANJE"),
          yes("Samo STANOVANJE"),
        ],
      },
    ],
  },
  {
    id: "izvozi_podpora",
    title: "Izvozi, CAD/GIS in podpora",
    rows: [
      {
        id: "pdf_v4",
        label: "PDF v4 z žigom virov in datumom stanja",
        cells: [YES, yes("Lasten logotip"), yes("White-label"), YES],
      },
      {
        id: "cad_gis",
        label: "AutoCAD R2018 DXF + GPKG (EPSG:3794, 100 m kontekst)",
        cells: [
          yes(`${String(ENTITLEMENT_MATRIX.pro.monthlyDxfIncluded)} / mes`),
          yes(
            `${String(ENTITLEMENT_MATRIX.pro_plus.monthlyDxfIncluded)} / mes`
          ),
          yes(`${String(ENTITLEMENT_MATRIX.studio.monthlyDxfIncluded)} / mes`),
          yes("Po meri"),
        ],
      },
      {
        id: "monthly_quota",
        label: "Mesečna kvota poročil",
        cells: [
          text(String(ENTITLEMENT_MATRIX.pro.monthlyReports)),
          text(String(ENTITLEMENT_MATRIX.pro_plus.monthlyReports)),
          text(String(ENTITLEMENT_MATRIX.studio.monthlyReports)),
          text("Po meri"),
        ],
      },
      {
        id: "rest_api",
        label: "REST API dostop (zahtev/mes)",
        cells: [
          yes(formatIntSI(ENTITLEMENT_MATRIX.pro.apiReqPerMonth)),
          yes(formatIntSI(ENTITLEMENT_MATRIX.pro_plus.apiReqPerMonth)),
          yes(formatIntSI(ENTITLEMENT_MATRIX.studio.apiReqPerMonth)),
          yes("20.000+ (po meri)"),
        ],
      },
      {
        id: "seats_b2g",
        label: "Ekipni sedeži / UJP B2G e-Račun",
        cells: [
          text(`${String(ENTITLEMENT_MATRIX.pro.seats)} sedež`),
          text(`${String(ENTITLEMENT_MATRIX.pro_plus.seats)} sedeži`),
          text(`${String(ENTITLEMENT_MATRIX.studio.seats)} sedežev`),
          yes("Po meri + UJP e-Račun"),
        ],
      },
    ],
  },
]

function MatrixCell({ cell }: { readonly cell: MatrixCellValue }) {
  if (cell.kind === "excluded") {
    return (
      <span
        className="text-sm text-[var(--gp-ink-muted)]/60"
        aria-label="Ni vključeno"
      >
        —
      </span>
    )
  }

  if (cell.kind === "text") {
    return (
      <span className="gp-num text-xs font-medium text-[var(--gp-ink)]">
        {cell.label}
      </span>
    )
  }

  return (
    <span className="inline-flex flex-col items-center justify-center gap-0.5">
      <Check
        className="h-4 w-4 text-[var(--gp-positive-soft-fg)]"
        aria-label="Vključeno"
      />
      {cell.label ? (
        <span className="text-[11px] leading-tight text-[var(--gp-ink-muted)]">
          {cell.label}
        </span>
      ) : null}
    </span>
  )
}

export function CenikComparisonMatrix({
  tab,
  expanded,
  onToggle,
}: {
  readonly tab: "zasebniki" | "podjetja"
  readonly expanded: boolean
  readonly onToggle: () => void
}) {
  const columns =
    tab === "zasebniki" ? CONSUMER_MATRIX_COLUMNS : BUSINESS_MATRIX_COLUMNS
  const sections =
    tab === "zasebniki" ? CONSUMER_MATRIX_SECTIONS : BUSINESS_MATRIX_SECTIONS
  const panelId = `cenik-matrix-${tab}`

  return (
    <div id="primerjava-paketov" className="scroll-mt-24">
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] px-5 py-4 text-left transition hover:border-[var(--gp-accent)]"
      >
        <span className="text-sm font-semibold text-[var(--gp-ink)] sm:text-base">
          Podrobna primerjava paketov — kaj točno vključuje vsak paket
        </span>
        <ChevronDown
          className={`h-5 w-5 shrink-0 text-[var(--gp-ink-muted)] transition-transform duration-200 ${
            expanded ? "rotate-180" : ""
          }`}
          aria-hidden="true"
        />
      </button>

      {expanded ? (
        <div
          id={panelId}
          className="mt-3 overflow-hidden rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)]"
        >
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-[var(--gp-line)] bg-[var(--gp-surface-muted)]">
                  <th
                    scope="col"
                    className="w-[30%] px-4 py-3 font-semibold text-[var(--gp-ink)]"
                  >
                    Vsebina in zmožnosti
                  </th>
                  {columns.map((col) => (
                    <th
                      key={col.id}
                      scope="col"
                      className="px-3 py-3 text-center font-semibold text-[var(--gp-ink)]"
                    >
                      <span className="block leading-tight">{col.label}</span>
                      <span className="gp-num mt-0.5 block text-[11px] font-normal text-[var(--gp-ink-muted)]">
                        {col.sublabel}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--gp-line)]">
                {sections.map((section) => (
                  <SectionBlock
                    key={section.id}
                    section={section}
                    colSpan={columns.length + 1}
                  />
                ))}
              </tbody>
            </table>
          </div>

          {tab === "zasebniki" ? (
            <div className="border-t border-[var(--gp-line)] bg-[var(--gp-surface-muted)] px-4 py-3 text-xs text-[var(--gp-ink-muted)]">
              <strong className="font-semibold text-[var(--gp-ink)]">
                Samostojni CAD DXF (9,90 € / parcelo):
              </strong>{" "}
              vključuje AutoCAD R2018 DXF in spremljevalni GPKG v{" "}
              <span className="font-mono">EPSG:3794</span> (D96/TM) s 100 m
              kontekstnim pasom okoli parcele — brez PDF poročila in analiz
              tveganj.
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function SectionBlock({
  section,
  colSpan,
}: {
  readonly section: MatrixSection
  readonly colSpan: number
}) {
  return (
    <>
      <tr className="bg-[var(--gp-bg)]">
        <th
          colSpan={colSpan}
          scope="colgroup"
          className="px-4 py-2 font-mono text-[11px] font-semibold tracking-wide text-[var(--gp-ink-muted)] uppercase"
        >
          {section.title}
        </th>
      </tr>
      {section.rows.map((row) => (
        <tr key={row.id} className="hover:bg-[var(--gp-surface-muted)]/40">
          <th
            scope="row"
            className="px-4 py-2.5 text-left font-medium text-[var(--gp-ink)]"
          >
            <span>{row.label}</span>
            {row.note ? (
              <span className="mt-0.5 block text-[11px] font-normal text-[var(--gp-ink-muted)]">
                {row.note}
              </span>
            ) : null}
          </th>
          {row.spanNote ? (
            <td
              colSpan={colSpan - 1}
              className="px-3 py-2.5 text-center text-xs text-[var(--gp-ink-muted)]"
            >
              {row.spanNote}
            </td>
          ) : (
            row.cells.map((cell, idx) => (
              <td
                key={`${row.id}-${String(idx)}`}
                className="px-3 py-2.5 text-center"
              >
                <MatrixCell cell={cell} />
              </td>
            ))
          )}
        </tr>
      ))}
    </>
  )
}
