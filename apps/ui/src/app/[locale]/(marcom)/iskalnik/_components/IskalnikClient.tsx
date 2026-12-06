"use client"

import { useState } from "react"

import { Logo } from "@/components/brand/Logo"
import { ThemeToggle } from "@/components/theme/ThemeToggle"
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

export function IskalnikClient({
  initialResults,
}: {
  initialResults: CriteriaResult[]
}) {
  const [nrp, setNrp] = useState("")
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
    if (nrp) params.set("nrp", nrp)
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
    <div className="min-h-screen bg-[var(--gp-bg)] px-4 py-8 text-[var(--gp-ink)] sm:px-6 lg:px-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="gp-nav sticky top-4 z-30 mx-auto flex w-full max-w-6xl items-center justify-between rounded-full border border-[var(--gp-line)] bg-[var(--gp-nav-bg)] px-5 py-2.5 shadow-[var(--gp-nav-shadow)] backdrop-blur-md">
          <Link href="/" className="inline-flex items-center">
            <Logo wordmarkPx={27} />
          </Link>
          <div className="flex items-center gap-4">
            <Link
              href="/zemljevid"
              className="text-sm font-medium text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
            >
              Zemljevid
            </Link>
            <ThemeToggle />
          </div>
        </header>

        <h1 className="pt-2 text-[clamp(1.75rem,3.6vw,2.6rem)] font-extrabold tracking-[-0.02em]">
          Iskalnik parcel po merilih
        </h1>

        <form
          onSubmit={(e) => {
            void handleSearch(e)
          }}
          className="grid gap-3 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5 sm:grid-cols-3 lg:grid-cols-4"
        >
          <input
            type="text"
            value={nrp}
            onChange={(e) => {
              setNrp(e.target.value)
            }}
            placeholder="NRP koda (npr. SSse)"
            className="rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm"
          />
          <input
            type="number"
            value={minArea}
            onChange={(e) => {
              setMinArea(e.target.value)
            }}
            placeholder="Min. površina (m²)"
            className="gp-num rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm"
          />
          <input
            type="number"
            value={maxArea}
            onChange={(e) => {
              setMaxArea(e.target.value)
            }}
            placeholder="Maks. površina (m²)"
            className="gp-num rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm"
          />
          <select
            value={meja}
            onChange={(e) => {
              setMeja(e.target.value)
            }}
            className="rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm"
          >
            <option value="">Urejenost meje (vse)</option>
            <option value="UREJENA">Urejena</option>
            <option value="DELNO_UREJENA">Delno urejena</option>
            <option value="NEUREJENA">Neurejena</option>
          </select>
          <select
            value={legalClass}
            onChange={(e) => {
              setLegalClass(e.target.value)
            }}
            className="rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm"
          >
            <option value="">Razred legalizacije (vsi)</option>
            <option value="A">Razred A</option>
            <option value="B">Razred B</option>
            <option value="C">Razred C</option>
            <option value="D">Razred D</option>
          </select>
          <input
            type="number"
            value={maxSlope}
            onChange={(e) => {
              setMaxSlope(e.target.value)
            }}
            placeholder="Maks. naklon (°)"
            className="gp-num rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm"
          />
          <input
            type="number"
            value={minRectW}
            onChange={(e) => {
              setMinRectW(e.target.value)
            }}
            placeholder="Min. širina včrtanega pravokotnika (m)"
            className="gp-num rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm"
          />
          <button
            type="submit"
            className="rounded-full bg-[var(--gp-accent)] px-5 py-2 text-sm font-semibold text-[var(--gp-accent-contrast)] hover:bg-[var(--gp-accent-strong)]"
          >
            Poiščite parcele
          </button>
        </form>

        <section className="grid gap-3 sm:grid-cols-2">
          {results.map((r) => (
            <Link
              key={r.eid}
              href={`/povzetek/${String(r.ko_id)}/${encodeURIComponent(r.parcel_number)}`}
              className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-4 hover:border-[var(--gp-accent)]"
            >
              <p className="font-mono text-xs text-[var(--gp-ink-muted)]">
                k.o. {r.ko_name} ({r.ko_id}) · {r.municipality}
              </p>
              <p className="mt-1 text-lg font-bold">
                Parcela <span className="gp-num">{r.parcel_number}</span>
              </p>
              <p className="gp-num text-sm text-[var(--gp-ink-muted)]">
                {formatAreaM2(r.area_official_m2)} ·{" "}
                {r.boundary_status === "UREJENA"
                  ? "Urejena meja"
                  : r.boundary_status === "DELNO_UREJENA"
                    ? "Delno urejena meja"
                    : r.boundary_status === "NEUREJENA"
                      ? "Neurejena meja"
                      : "ni podatka"}
              </p>
            </Link>
          ))}
        </section>
      </div>
    </div>
  )
}
