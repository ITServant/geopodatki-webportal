"use client"

import {
  AlertTriangle,
  FileText,
  Map as MapIcon,
  MapPin,
  Ruler,
  Search,
  ShieldCheck,
} from "lucide-react"
import { useState } from "react"

import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { formatAreaM2 } from "@/lib/format-si"
import { Link } from "@/lib/navigation"

interface CriteriaResult {
  eid: string
  ko_id: number
  ko_name: string
  parcel_number: string
  municipality: string
  area_official_m2: number
  boundary_status: string | null
}

const NRP_OPTIONS = [
  { value: "", label: "Vsa zemljišča" },
  { value: "SS", label: "Stanovanjska (SS)" },
  { value: "CU", label: "Mešana (CU/CD)" },
  { value: "K", label: "Kmetijska (K1/K2)" },
  { value: "G", label: "Gozdna (G)" },
  { value: "IG", label: "Gospodarska (IG/IK)" },
  { value: "custom", label: "Koda po meri" },
] as const

export function IskalnikClient({
  initialResults,
}: {
  initialResults: CriteriaResult[]
}) {
  const [nrpPreset, setNrpPreset] = useState("")
  const [customNrp, setCustomNrp] = useState("")
  const [minArea, setMinArea] = useState("")
  const [maxArea, setMaxArea] = useState("")
  const [meja, setMeja] = useState("")
  const [legalClass, setLegalClass] = useState("")
  const [maxSlope, setMaxSlope] = useState("")
  const [minRectW, setMinRectW] = useState("")
  const [results, setResults] = useState<CriteriaResult[]>(initialResults)

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault()
    const params = new URLSearchParams()
    const effectiveNrp = nrpPreset === "custom" ? customNrp.trim() : nrpPreset
    if (effectiveNrp) params.set("nrp", effectiveNrp)
    if (minArea) params.set("minArea", minArea)
    if (maxArea) params.set("maxArea", maxArea)
    if (meja) params.set("meja", meja)
    if (legalClass) params.set("class", legalClass)
    if (maxSlope) params.set("maxSlope", maxSlope)
    if (minRectW) params.set("minRectW", minRectW)

    const res = await fetch(`/api/search/criteria?${params.toString()}`)
    if (res.ok) {
      const data = (await res.json()) as { results?: CriteriaResult[] }
      setResults(data.results ?? [])
    }
  }

  return (
    <div className="min-h-screen bg-[var(--gp-bg)] text-[var(--gp-ink)]">
      <MarcomHeader />
      <div className="mx-auto w-full max-w-[1440px] space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        <div className="space-y-1 pt-2">
          <h1 className="text-[clamp(1.75rem,3.6vw,2.6rem)] font-extrabold tracking-[-0.02em]">
            Iskalnik parcel po merilih
          </h1>
          <p className="text-sm text-[var(--gp-ink-muted)]">
            Filtrirajte zemljišča glede na namensko rabo, velikost, urejenost
            meje in naklon terena.
          </p>
          <p className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] px-3.5 py-2 text-xs text-[var(--gp-ink-muted)]">
            Javna beta: kriterijsko iskanje trenutno pokriva indeksirane k.o. —
            za celotno Slovenijo uporabite{" "}
            <Link
              href="/"
              className="font-semibold text-[var(--gp-accent)] underline"
            >
              interaktivni zemljevid
            </Link>
            .
          </p>
        </div>

        <form
          onSubmit={(e) => {
            void handleSearch(e)
          }}
          className="grid gap-4 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5 sm:grid-cols-2 lg:grid-cols-4"
        >
          <label className="space-y-1 text-xs font-medium text-[var(--gp-ink-muted)]">
            <span>Namenska raba zemljišča</span>
            <select
              aria-label="Namenska raba zemljišča"
              value={nrpPreset}
              onChange={(e) => {
                setNrpPreset(e.target.value)
              }}
              className="w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm text-[var(--gp-ink)]"
            >
              {NRP_OPTIONS.map((opt) => (
                <option key={opt.value || "all"} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          {nrpPreset === "custom" ? (
            <label className="space-y-1 text-xs font-medium text-[var(--gp-ink-muted)]">
              <span>Koda NRP po meri</span>
              <input
                type="text"
                value={customNrp}
                onChange={(e) => {
                  setCustomNrp(e.target.value)
                }}
                placeholder="Npr. SSse"
                className="w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm text-[var(--gp-ink)]"
              />
            </label>
          ) : null}

          <label className="space-y-1 text-xs font-medium text-[var(--gp-ink-muted)]">
            <span>Najmanjša površina (m²)</span>
            <input
              type="number"
              value={minArea}
              onChange={(e) => {
                setMinArea(e.target.value)
              }}
              placeholder="Npr. 400"
              className="gp-num w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm text-[var(--gp-ink)]"
            />
          </label>

          <label className="space-y-1 text-xs font-medium text-[var(--gp-ink-muted)]">
            <span>Največja površina (m²)</span>
            <input
              type="number"
              value={maxArea}
              onChange={(e) => {
                setMaxArea(e.target.value)
              }}
              placeholder="Npr. 2000"
              className="gp-num w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm text-[var(--gp-ink)]"
            />
          </label>

          <label className="space-y-1 text-xs font-medium text-[var(--gp-ink-muted)]">
            <span>Urejenost meje</span>
            <select
              value={meja}
              onChange={(e) => {
                setMeja(e.target.value)
              }}
              className="w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm text-[var(--gp-ink)]"
            >
              <option value="">Vse meje</option>
              <option value="UREJENA">Urejena</option>
              <option value="DELNO_UREJENA">Delno urejena</option>
              <option value="NEUREJENA">Neurejena</option>
            </select>
          </label>

          <label className="space-y-1 text-xs font-medium text-[var(--gp-ink-muted)]">
            <span>Razred legalizacije</span>
            <select
              value={legalClass}
              onChange={(e) => {
                setLegalClass(e.target.value)
              }}
              className="w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm text-[var(--gp-ink)]"
            >
              <option value="">Vsi razredi</option>
              <option value="A">Razred A</option>
              <option value="B">Razred B</option>
              <option value="C">Razred C</option>
              <option value="D">Razred D</option>
            </select>
          </label>

          <label className="space-y-1 text-xs font-medium text-[var(--gp-ink-muted)]">
            <span>Največji naklon (°)</span>
            <input
              type="number"
              value={maxSlope}
              onChange={(e) => {
                setMaxSlope(e.target.value)
              }}
              placeholder="Npr. 15"
              className="gp-num w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm text-[var(--gp-ink)]"
            />
          </label>

          <label className="space-y-1 text-xs font-medium text-[var(--gp-ink-muted)]">
            <span>Min. širina pravokotnika (m)</span>
            <input
              type="number"
              value={minRectW}
              onChange={(e) => {
                setMinRectW(e.target.value)
              }}
              placeholder="Npr. 12"
              className="gp-num w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm text-[var(--gp-ink)]"
            />
          </label>

          <div className="flex items-end">
            <button
              type="submit"
              className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-full bg-[var(--gp-accent-strong)] px-5 py-2 text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)]"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              Poiščite parcele
            </button>
          </div>
        </form>

        <section className="grid gap-4 sm:grid-cols-2">
          {results.map((r) => {
            const isClean = r.boundary_status === "UREJENA"
            const statusText = isClean
              ? "Urejena meja"
              : r.boundary_status === "DELNO_UREJENA"
                ? "Delno urejena meja"
                : r.boundary_status === "NEUREJENA"
                  ? "Neurejena meja"
                  : "Status ni znan"

            return (
              <div
                key={r.eid}
                className="flex flex-col justify-between gap-4 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5 transition hover:border-[var(--gp-accent)]"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--gp-ink-muted)]">
                      <MapPin
                        className="h-3.5 w-3.5 text-[var(--gp-accent)]"
                        aria-hidden="true"
                      />
                      k.o. {r.ko_name} ({r.ko_id}) · {r.municipality}
                    </span>
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold"
                      style={{
                        backgroundColor: isClean
                          ? "var(--gp-status-ok)"
                          : "var(--gp-status-warn)",
                        color: "var(--gp-status-contrast)",
                      }}
                    >
                      {isClean ? (
                        <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                      )}
                      {statusText}
                    </span>
                  </div>

                  <p className="text-lg font-bold text-[var(--gp-ink)]">
                    Parcela <span className="gp-num">{r.parcel_number}</span>
                  </p>

                  <span className="gp-num inline-flex items-center gap-1.5 rounded-lg bg-[var(--gp-surface-muted)] px-2.5 py-1 text-xs font-semibold text-[var(--gp-ink)]">
                    <Ruler
                      className="h-3.5 w-3.5 text-[var(--gp-accent)]"
                      aria-hidden="true"
                    />
                    {formatAreaM2(r.area_official_m2)}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2 border-t border-[var(--gp-line)] pt-3">
                  <Link
                    href={`/?ko=${String(r.ko_id)}&st=${encodeURIComponent(r.parcel_number)}`}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-1.5 text-xs font-semibold text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)]"
                  >
                    <MapIcon
                      className="h-3.5 w-3.5 text-[var(--gp-accent)]"
                      aria-hidden="true"
                    />
                    Poglejte na zemljevidu
                  </Link>
                  <Link
                    href={`/povzetek/${String(r.ko_id)}/${encodeURIComponent(r.parcel_number.replaceAll("/", "-"))}`}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[var(--gp-accent-strong)] px-3 py-1.5 text-xs font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)]"
                  >
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    Odprite povzetek
                  </Link>
                </div>
              </div>
            )
          })}
        </section>
      </div>
      <MarcomFooter />
    </div>
  )
}
