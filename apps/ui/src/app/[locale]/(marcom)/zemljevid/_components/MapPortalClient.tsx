"use client"

import {
  PRIMER_PRIKAZA_PARCELS,
  type ParcelSummaryV1,
} from "@itservant/mod-cadastre"
import { AlertTriangle, CheckCircle2, Layers, Lock, Search } from "lucide-react"
import { Map as MapLibreMap, type MapMouseEvent } from "maplibre-gl"
import { useCallback, useEffect, useRef, useState } from "react"

import { Logo } from "@/components/brand/Logo"
import { ThemeToggle } from "@/components/theme/ThemeToggle"
import { formatAreaM2 } from "@/lib/format-si"
import { Link } from "@/lib/navigation"

interface SuggestItem {
  source: "gurs" | "photon"
  eid: string | null
  koId: number | null
  koName: string | null
  parcelNumber: string | null
  addressLabel: string
  centroid: [number, number] | null
}

type DofEpochKey = "1997_2001" | "2006" | "2021_2023"

function getCssToken(name: string, fallback: string): string {
  if (typeof window === "undefined") return fallback
  const val = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim()

  return val || fallback
}

function boundaryBadgeText(status: ParcelSummaryV1["boundaryStatus"]) {
  switch (status) {
    case "UREJENA":
      return { label: "Urejena meja", ok: true }
    case "DELNO_UREJENA":
      return { label: "Delno urejena meja", ok: false }
    case "NEUREJENA":
      return { label: "Neurejena meja", ok: false }

    default:
      return { label: "Podatek ni na voljo", ok: false }
  }
}

export function MapPortalClient({
  dofArchiveEnabled,
}: {
  dofArchiveEnabled: boolean
}) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<MapLibreMap | null>(null)

  const [isMapMoving, setIsMapMoving] = useState(false)
  const [query, setQuery] = useState("")
  const [suggestions, setSuggestions] = useState<SuggestItem[]>([])
  const [selectedParcel, setSelectedParcel] = useState<ParcelSummaryV1>(
    PRIMER_PRIKAZA_PARCELS[0]!
  )
  const [showStavbeObris, setShowStavbeObris] = useState(true)
  const [dofEpoch, setDofEpoch] = useState<DofEpochKey>("2021_2023")

  const selectByKoSt = useCallback((ko: number, st: string) => {
    const match = PRIMER_PRIKAZA_PARCELS.find(
      (p) => p.koId === ko && p.parcelNumber === st
    )
    if (match) {
      setSelectedParcel(match)
    }
  }, [])

  useEffect(() => {
    const container = mapContainerRef.current
    if (!container || mapRef.current) return

    const bgColor = getCssToken("--gp-bg", "")
    const lineColor = getCssToken("--gp-line-control", "")
    const accentColor = getCssToken("--gp-accent", "")
    const surfaceColor = getCssToken("--gp-surface", "")

    const map = new MapLibreMap({
      container,
      center: [14.5058, 46.0569],
      zoom: 14,
      style: {
        version: 8,
        sources: {
          "sample-parcels": {
            type: "geojson",
            data: {
              type: "FeatureCollection",
              features: PRIMER_PRIKAZA_PARCELS.map((p, idx) => ({
                type: "Feature",
                id: idx + 1,
                properties: {
                  ko: String(p.koId),
                  st: p.parcelNumber,
                },
                geometry: {
                  type: "Polygon",
                  coordinates: [
                    [
                      [14.502 + idx * 0.004, 46.055],
                      [14.505 + idx * 0.004, 46.055],
                      [14.505 + idx * 0.004, 46.057],
                      [14.502 + idx * 0.004, 46.057],
                      [14.502 + idx * 0.004, 46.055],
                    ],
                  ],
                },
              })),
            },
          },
        },
        layers: [
          {
            id: "background",
            type: "background",
            paint: { "background-color": bgColor },
          },
          {
            id: "parcels-fill",
            type: "fill",
            source: "sample-parcels",
            paint: {
              "fill-color": surfaceColor,
              "fill-opacity": 0.18,
            },
          },
          {
            id: "parcels-outline",
            type: "line",
            source: "sample-parcels",
            paint: {
              "line-color": lineColor,
              "line-width": 1.5,
            },
          },
          {
            id: "parcel-selected",
            type: "line",
            source: "sample-parcels",
            paint: {
              "line-color": accentColor,
              "line-width": 2.5,
            },
          },
        ],
      },
    })

    map.on("movestart", () => {
      setIsMapMoving(true)
    })
    map.on("moveend", () => {
      setIsMapMoving(false)
    })
    map.on("click", (e: MapMouseEvent) => {
      const features = map.queryRenderedFeatures(e.point, {
        layers: ["parcels-fill"],
      })
      const first = features[0]
      const koProp = Number(first?.properties?.ko)
      const stProp = String(first?.properties?.st ?? "")
      if (Number.isSafeInteger(koProp) && stProp) {
        selectByKoSt(koProp, stProp)
      }
    })

    mapRef.current = map

    const observer = new MutationObserver(() => {
      if (!mapRef.current) return
      mapRef.current.setPaintProperty(
        "background",
        "background-color",
        getCssToken("--gp-bg", "")
      )
      mapRef.current.setPaintProperty(
        "parcels-fill",
        "fill-color",
        getCssToken("--gp-surface", "")
      )
      mapRef.current.setPaintProperty(
        "parcels-outline",
        "line-color",
        getCssToken("--gp-line-control", "")
      )
      mapRef.current.setPaintProperty(
        "parcel-selected",
        "line-color",
        getCssToken("--gp-accent", "")
      )
    })
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    })

    return () => {
      observer.disconnect()
      map.remove()
      mapRef.current = null
    }
  }, [selectByKoSt])

  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed.length < 2) {
      return
    }

    let cancelled = false
    const timer = setTimeout(() => {
      const load = async () => {
        try {
          const res = await fetch(
            `/api/search/suggest?q=${encodeURIComponent(trimmed)}&limit=6`
          )
          if (!res.ok || cancelled) return
          const data = (await res.json()) as { suggestions?: SuggestItem[] }
          if (!cancelled) {
            setSuggestions(data.suggestions ?? [])
          }
        } catch {
          if (!cancelled) {
            setSuggestions([])
          }
        }
      }
      void load()
    }, 200)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [query])

  const badge = boundaryBadgeText(selectedParcel.boundaryStatus)
  const selectedEpochUnavailable =
    dofEpoch !== "2021_2023" && !dofArchiveEnabled

  return (
    <div
      data-map-moving={isMapMoving ? "true" : "false"}
      className="relative flex min-h-screen flex-col bg-[var(--gp-bg)] text-[var(--gp-ink)]"
    >
      <header className="gp-nav sticky top-4 z-30 mx-auto mt-4 flex w-[calc(100%-2rem)] max-w-6xl items-center justify-between rounded-full border border-[var(--gp-line)] bg-[var(--gp-nav-bg)] px-5 py-2.5 shadow-[var(--gp-nav-shadow)] backdrop-blur-md">
        <Link href="/" className="inline-flex items-center">
          <Logo wordmarkPx={26} />
        </Link>
        <div className="flex items-center gap-4">
          <Link
            href="/iskalnik"
            className="text-sm font-medium text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
          >
            Iskalnik
          </Link>
          <Link
            href="/izracun"
            className="text-sm font-medium text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
          >
            Izračun
          </Link>
          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-6xl flex-1 gap-6 px-4 py-6 lg:grid-cols-[1fr_400px]">
        <section className="relative min-h-[460px] overflow-hidden rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)]">
          <div
            className={`gp-map-overlay absolute top-4 right-4 left-4 z-20 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-3 shadow-sm ${isMapMoving ? "" : "backdrop-blur-md"}`}
          >
            <label className="flex items-center gap-2">
              <Search
                className="h-4 w-4 text-[var(--gp-ink-muted)]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => {
                  const next = e.target.value
                  setQuery(next)
                  if (next.trim().length < 2) {
                    setSuggestions([])
                  }
                }}
                placeholder="Vnesite naslov, k.o. ali številko parcele ..."
                className="w-full bg-transparent text-sm text-[var(--gp-ink)] placeholder:text-[var(--gp-ink-muted)] focus:outline-none"
              />
            </label>
            {suggestions.length > 0 ? (
              <ul className="mt-2 list-none divide-y divide-[var(--gp-line)] border-t border-[var(--gp-line)] pt-1">
                {suggestions.map((s) => (
                  <li key={`${s.source}-${s.addressLabel}`}>
                    <button
                      type="button"
                      onClick={() => {
                        if (s.koId && s.parcelNumber) {
                          selectByKoSt(s.koId, s.parcelNumber)
                        }
                        setSuggestions([])
                      }}
                      className="flex w-full items-center justify-between py-1.5 text-left text-sm hover:text-[var(--gp-accent)]"
                    >
                      <span>{s.addressLabel}</span>
                      <span className="font-mono text-xs text-[var(--gp-ink-muted)]">
                        {s.source.toUpperCase()}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          <div
            ref={mapContainerRef}
            className="h-full min-h-[460px] w-full"
            aria-label="Interaktivni katastrski zemljevid"
          />

          <div className="absolute right-4 bottom-4 left-4 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-3">
            <button
              type="button"
              onClick={() => {
                setShowStavbeObris((prev) => !prev)
              }}
              aria-pressed={showStavbeObris}
              className="inline-flex items-center gap-2 rounded-full border border-[var(--gp-line-control)] px-3 py-1 text-xs font-semibold text-[var(--gp-ink)]"
            >
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              STAVBE vs. STAVBE_OBRIS:{" "}
              {showStavbeObris ? "Vključeno" : "Izključeno"}
            </button>

            <div
              role="group"
              aria-label="Zgodovinski DOF sloj"
              className="flex flex-wrap items-center gap-1.5 text-xs"
            >
              {(["1997_2001", "2006", "2021_2023"] as DofEpochKey[]).map(
                (epoch) => (
                  <button
                    key={epoch}
                    type="button"
                    onClick={() => {
                      setDofEpoch(epoch)
                    }}
                    className={`rounded-full px-2.5 py-1 font-mono font-medium ${
                      dofEpoch === epoch
                        ? "bg-[var(--gp-accent)] text-[var(--gp-accent-contrast)]"
                        : "bg-[var(--gp-surface-muted)] text-[var(--gp-ink-muted)]"
                    }`}
                  >
                    {epoch === "2021_2023" ? "DOF025 (2021–2023)" : epoch}
                  </button>
                )
              )}
            </div>
          </div>
        </section>

        <aside className="gp-sheet space-y-4 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="font-mono text-xs text-[var(--gp-ink-muted)]">
                k.o. {selectedParcel.koName} ({selectedParcel.koId})
              </p>
              <h1 className="text-xl font-extrabold text-[var(--gp-ink)]">
                Parcela{" "}
                <span className="gp-num">{selectedParcel.parcelNumber}</span>
              </h1>
            </div>
            <span
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold"
              style={{
                backgroundColor: badge.ok
                  ? "var(--gp-status-ok)"
                  : "var(--gp-status-warn)",
                color: "var(--gp-status-contrast)",
              }}
            >
              {badge.ok ? (
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {badge.label}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 rounded-xl bg-[var(--gp-surface-muted)] p-3 text-sm">
            <div>
              <p className="text-xs text-[var(--gp-ink-muted)]">
                Uradna površina
              </p>
              <p className="gp-num font-bold text-[var(--gp-ink)]">
                {formatAreaM2(selectedParcel.areaOfficialM2)}
              </p>
            </div>
            <div>
              <p className="text-xs text-[var(--gp-ink-muted)]">Ortofoto</p>
              <p className="font-mono text-xs font-semibold text-[var(--gp-ink)]">
                {selectedEpochUnavailable
                  ? `${dofEpoch}: ni na voljo`
                  : "DOF025 (CC BY 4.0)"}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-[var(--gp-ink-muted)] uppercase">
              Namenska raba (NRP)
            </p>
            <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[var(--gp-surface-muted)]">
              {selectedParcel.nrpSplit.map((seg, idx) => (
                <div
                  key={seg.code}
                  style={{
                    width: `${String(seg.pct)}%`,
                    backgroundColor:
                      idx === 0 ? "var(--gp-accent)" : "var(--gp-line-control)",
                  }}
                />
              ))}
            </div>
            <ul className="list-none space-y-1 text-xs text-[var(--gp-ink-muted)]">
              {selectedParcel.nrpSplit.map((seg) => (
                <li key={seg.code} className="flex justify-between">
                  <span>
                    <strong className="font-mono text-[var(--gp-ink)]">
                      {seg.code}
                    </strong>{" "}
                    {seg.label}
                  </span>
                  <span className="gp-num font-semibold">{seg.pct} %</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-2 rounded-xl border border-dashed border-[var(--gp-line-control)] bg-[var(--gp-surface-muted)] p-3">
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--gp-ink)]">
              <Lock
                className="h-3.5 w-3.5 text-[var(--gp-accent)]"
                aria-hidden="true"
              />
              Zaklenjeni podatki v poročilu o nepremičnini
            </p>
            <ul className="list-none space-y-1 text-xs text-[var(--gp-ink-muted)]">
              <li className="blur-[2px] select-none">
                GZ-1C časovni pogoj (1. 1. 2005 / 2006)
              </li>
              <li className="blur-[2px] select-none">
                Mnenjedajalci (Občina, ARSO, ZVKD)
              </li>
              <li className="blur-[2px] select-none">
                Komunalna infrastruktura ZKGJI in DXF (EPSG:3794)
              </li>
            </ul>
          </div>

          <div className="flex flex-col gap-2">
            <Link
              href={`/povzetek/${String(selectedParcel.koId)}/${encodeURIComponent(selectedParcel.parcelNumber)}`}
              className="inline-flex justify-center rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-4 py-2 text-sm font-semibold text-[var(--gp-ink)] hover:bg-[var(--gp-bg)]"
            >
              Odprite brezplačni povzetek
            </Link>
            <Link
              href={`/analiza/${String(selectedParcel.koId)}/${encodeURIComponent(selectedParcel.parcelNumber)}`}
              className="inline-flex justify-center rounded-full bg-[var(--gp-accent)] px-4 py-2 text-sm font-semibold text-[var(--gp-accent-contrast)] hover:bg-[var(--gp-accent-strong)]"
            >
              Odklenite poročilo in DXF
            </Link>
          </div>
        </aside>
      </main>
    </div>
  )
}
