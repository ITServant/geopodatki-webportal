"use client"

import {
  PRIMER_PRIKAZA_PARCELS,
  type ParcelSummaryV1,
} from "@itservant/mod-cadastre"
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  Layers,
  Lock,
  X,
} from "lucide-react"
import {
  addProtocol,
  Map as MapLibreMap,
  type MapMouseEvent,
  type StyleSpecification,
} from "maplibre-gl"
import { useSearchParams } from "next/navigation"
import { Protocol } from "pmtiles"
import { useCallback, useEffect, useRef, useState } from "react"

import { Logo } from "@/components/brand/Logo"
import {
  AddressOmnibox,
  type OmniboxSuggestion,
} from "@/components/search/AddressOmnibox"
import { ThemeToggle } from "@/components/theme/ThemeToggle"
import { formatAreaM2 } from "@/lib/format-si"
import { Link } from "@/lib/navigation"

type DofEpochKey = "1997_2001" | "2006" | "2021_2023"

let pmtilesRegistered = false

function ensurePmtilesProtocol(): void {
  if (pmtilesRegistered || typeof window === "undefined") return
  try {
    const protocol = new Protocol()
    addProtocol("pmtiles", protocol.tile)
    pmtilesRegistered = true
  } catch {
    // Protocol already registered in HMR
  }
}

function getCssToken(name: string, fallback: string): string {
  if (typeof window === "undefined") return fallback
  const val = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim()

  return val || fallback
}

/**
 * Convert D96/TM (EPSG:3794) coordinates to approximate WGS84 [lon, lat]
 * when a suggestion centroid comes from GURS D96/TM rather than Photon WGS84.
 */
function toWgs84(coords: [number, number]): [number, number] {
  const [x, y] = coords
  if (Math.abs(x) <= 180 && Math.abs(y) <= 90) {
    return [x, y]
  }
  const lon = 15 + (x - 500_000) / 77_300
  const lat = 46.05 + (y - 101_000) / 111_150

  return [lon, lat]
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

function buildMapStyle(
  tilesBaseUrl: string | undefined,
  tokens: {
    bg: string
    surface: string
    surfaceMuted: string
    line: string
    lineControl: string
    accent: string
    nrpRes: string
  }
): StyleSpecification {
  const sampleFeatures = PRIMER_PRIKAZA_PARCELS.map((p, idx) => {
    const [lon, lat] = toWgs84(p.centroidD96TM)

    return {
      type: "Feature" as const,
      id: idx + 1,
      properties: {
        ko: String(p.koId),
        st: p.parcelNumber,
      },
      geometry: {
        type: "Polygon" as const,
        coordinates: [
          [
            [lon - 0.0012, lat - 0.0008],
            [lon + 0.0012, lat - 0.0008],
            [lon + 0.0012, lat + 0.0008],
            [lon - 0.0012, lat + 0.0008],
            [lon - 0.0012, lat - 0.0008],
          ],
        ],
      },
    }
  })

  const sources: StyleSpecification["sources"] = {
    "sample-parcels": {
      type: "geojson",
      data: {
        type: "FeatureCollection",
        features: sampleFeatures,
      },
    },
  }

  const layers: StyleSpecification["layers"] = [
    {
      id: "background",
      type: "background",
      paint: { "background-color": tokens.bg },
    },
  ]

  if (tilesBaseUrl) {
    const cleanBase = tilesBaseUrl.replace(/\/$/, "")
    sources.openmaptiles = {
      type: "vector",
      url: `pmtiles://${cleanBase}/slovenia.pmtiles`,
    }
    layers.push(
      {
        id: "omt-water",
        type: "fill",
        source: "openmaptiles",
        "source-layer": "water",
        paint: { "fill-color": tokens.surfaceMuted },
      },
      {
        id: "omt-landuse",
        type: "fill",
        source: "openmaptiles",
        "source-layer": "landuse",
        paint: { "fill-color": tokens.nrpRes, "fill-opacity": 0.45 },
      },
      {
        id: "omt-roads",
        type: "line",
        source: "openmaptiles",
        "source-layer": "transportation",
        paint: { "line-color": tokens.line, "line-width": 1.2 },
      },
      {
        id: "omt-buildings",
        type: "fill",
        source: "openmaptiles",
        "source-layer": "building",
        paint: { "fill-color": tokens.surface, "fill-opacity": 0.65 },
      }
    )
  }

  layers.push(
    {
      id: "parcels-fill",
      type: "fill",
      source: "sample-parcels",
      paint: {
        "fill-color": tokens.surface,
        "fill-opacity": 0.22,
      },
    },
    {
      id: "parcels-outline",
      type: "line",
      source: "sample-parcels",
      paint: {
        "line-color": tokens.lineControl,
        "line-width": 1.5,
      },
    },
    {
      id: "parcel-selected",
      type: "line",
      source: "sample-parcels",
      paint: {
        "line-color": tokens.accent,
        "line-width": 2.5,
      },
    }
  )

  return {
    version: 8,
    sources,
    layers,
  }
}

export function MapPortalClient({
  dofArchiveEnabled,
}: {
  dofArchiveEnabled: boolean
}) {
  const searchParams = useSearchParams()
  const mapContainerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<MapLibreMap | null>(null)

  const initialQuery = searchParams.get("q") ?? ""
  const initialKo = Number(searchParams.get("ko") ?? "")
  const initialSt = searchParams.get("st") ?? ""
  const initialLat = Number(searchParams.get("lat") ?? "")
  const initialLon = Number(searchParams.get("lon") ?? "")

  const [isMapMoving, setIsMapMoving] = useState(false)
  const [selectedParcel, setSelectedParcel] = useState<ParcelSummaryV1>(() => {
    if (Number.isSafeInteger(initialKo) && initialSt) {
      const found = PRIMER_PRIKAZA_PARCELS.find(
        (p) => p.koId === initialKo && p.parcelNumber === initialSt
      )
      if (found) return found
    }

    return PRIMER_PRIKAZA_PARCELS[0]!
  })
  const [customSelection, setCustomSelection] = useState<null | {
    label: string
    koId: number | null
    koName: string | null
    parcelNumber: string | null
  }>(() => {
    if (initialQuery && (!Number.isSafeInteger(initialKo) || !initialSt)) {
      return {
        label: initialQuery,
        koId: Number.isSafeInteger(initialKo) ? initialKo : null,
        koName: null,
        parcelNumber: initialSt || null,
      }
    }

    return null
  })
  const [showStavbeObris, setShowStavbeObris] = useState(true)
  const [dofEpoch, setDofEpoch] = useState<DofEpochKey>("2021_2023")
  const [sheetState, setSheetState] = useState<"peek" | "expanded" | "closed">(
    "peek"
  )

  const flyToCoordinates = useCallback(
    (coords: [number, number], zoom = 16) => {
      const map = mapRef.current
      if (!map) return
      const [lon, lat] = toWgs84(coords)
      map.flyTo({
        center: [lon, lat],
        zoom,
        essential: true,
      })
    },
    []
  )

  const selectByKoSt = useCallback(
    (ko: number, st: string, label?: string) => {
      const match = PRIMER_PRIKAZA_PARCELS.find(
        (p) => p.koId === ko && p.parcelNumber === st
      )
      if (match) {
        setSelectedParcel(match)
        setCustomSelection(null)
        flyToCoordinates(match.centroidD96TM, 16)
      } else {
        setCustomSelection({
          label: label ?? `Parcela ${st}`,
          koId: ko,
          koName: null,
          parcelNumber: st,
        })
      }
      setSheetState("peek")
    },
    [flyToCoordinates]
  )

  const handleSelectSuggestion = useCallback(
    (item: OmniboxSuggestion) => {
      if (item.centroid) {
        flyToCoordinates(item.centroid, 16.5)
      }
      if (item.koId !== null && item.parcelNumber) {
        selectByKoSt(item.koId, item.parcelNumber, item.addressLabel)

        return
      }
      setCustomSelection({
        label: item.addressLabel,
        koId: item.koId,
        koName: item.koName,
        parcelNumber: item.parcelNumber,
      })
      setSheetState("peek")
    },
    [flyToCoordinates, selectByKoSt]
  )

  useEffect(() => {
    const container = mapContainerRef.current
    if (!container || mapRef.current) return

    ensurePmtilesProtocol()

    const initialCenter: [number, number] = toWgs84(
      Number.isFinite(initialLon) &&
        Number.isFinite(initialLat) &&
        initialLon !== 0 &&
        initialLat !== 0
        ? [initialLon, initialLat]
        : selectedParcel.centroidD96TM
    )

    const tilesBaseUrl = process.env.NEXT_PUBLIC_TILES_BASE_URL?.trim()

    const map = new MapLibreMap({
      container,
      center: initialCenter,
      zoom: Number.isFinite(initialLat) && initialLat !== 0 ? 16 : 14.5,
      style: buildMapStyle(tilesBaseUrl, {
        bg: getCssToken("--gp-bg", "#FAFAF9"),
        surface: getCssToken("--gp-surface", "#FFFFFF"),
        surfaceMuted: getCssToken("--gp-surface-muted", "#F1F5F9"),
        line: getCssToken("--gp-line", "#E2E8F0"),
        lineControl: getCssToken("--gp-line-control", "#64748B"),
        accent: getCssToken("--gp-accent", "#C8431A"),
        nrpRes: getCssToken(
          "--gp-map-nrp-residential",
          "rgb(15 118 110 / 0.16)"
        ),
      }),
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
      const m = mapRef.current
      if (!m) return
      m.setPaintProperty(
        "background",
        "background-color",
        getCssToken("--gp-bg", "")
      )
      m.setPaintProperty(
        "parcels-fill",
        "fill-color",
        getCssToken("--gp-surface", "")
      )
      m.setPaintProperty(
        "parcels-outline",
        "line-color",
        getCssToken("--gp-line-control", "")
      )
      m.setPaintProperty(
        "parcel-selected",
        "line-color",
        getCssToken("--gp-accent", "")
      )
      if (m.getLayer("omt-water")) {
        m.setPaintProperty(
          "omt-water",
          "fill-color",
          getCssToken("--gp-surface-muted", "")
        )
      }
      if (m.getLayer("omt-roads")) {
        m.setPaintProperty(
          "omt-roads",
          "line-color",
          getCssToken("--gp-line", "")
        )
      }
      if (m.getLayer("omt-buildings")) {
        m.setPaintProperty(
          "omt-buildings",
          "fill-color",
          getCssToken("--gp-surface", "")
        )
      }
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
  }, [initialLat, initialLon, selectByKoSt, selectedParcel.centroidD96TM])

  const activeKoId = customSelection?.koId ?? selectedParcel.koId
  const activeParcelNumber =
    customSelection?.parcelNumber ?? selectedParcel.parcelNumber
  const activeKoName = customSelection?.koName ?? selectedParcel.koName
  const badge = boundaryBadgeText(selectedParcel.boundaryStatus)
  const selectedEpochUnavailable =
    dofEpoch !== "2021_2023" && !dofArchiveEnabled

  const povzetekHref = `/povzetek/${String(activeKoId ?? selectedParcel.koId)}/${encodeURIComponent(activeParcelNumber ?? selectedParcel.parcelNumber)}`
  const pdfHref = `${povzetekHref}/pdf`
  const analizaHref = `/analiza/${String(activeKoId ?? selectedParcel.koId)}/${encodeURIComponent(activeParcelNumber ?? selectedParcel.parcelNumber)}`

  return (
    <div
      data-map-moving={isMapMoving ? "true" : "false"}
      className="relative h-dvh w-full overflow-hidden bg-[var(--gp-bg)] text-[var(--gp-ink)]"
    >
      {/* Full-bleed MapLibre canvas */}
      <div
        ref={mapContainerRef}
        className="absolute inset-0 h-full w-full"
        aria-label="Interaktivni katastrski zemljevid"
      />

      {/* Floating Top Bar */}
      <header className="pointer-events-none absolute top-3 right-3 left-3 z-30 flex items-start gap-2 sm:top-4 sm:right-4 sm:left-4 sm:gap-3">
        <div
          className={`gp-map-overlay pointer-events-auto flex w-full max-w-2xl items-center gap-2 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-nav-bg)] p-1.5 shadow-[var(--gp-nav-shadow)] ${
            isMapMoving ? "" : "backdrop-blur-md"
          }`}
        >
          <Link
            href="/"
            aria-label="Domov na geopodatki.si"
            className="inline-flex shrink-0 items-center rounded-xl px-2 py-1.5 transition hover:bg-[var(--gp-surface-muted)]"
          >
            <Logo wordmarkPx={22} />
          </Link>

          <div className="min-w-0 flex-1">
            <AddressOmnibox
              mode="map"
              initialQuery={initialQuery}
              onSelectSuggestion={handleSelectSuggestion}
              onSubmitQuery={(q) => {
                setCustomSelection({
                  label: q,
                  koId: null,
                  koName: null,
                  parcelNumber: null,
                })
                setSheetState("peek")
              }}
            />
          </div>

          <div className="shrink-0 pr-0.5">
            <ThemeToggle />
          </div>
        </div>
      </header>

      {/* Reopen button when sheet is closed on mobile/desktop */}
      {sheetState === "closed" ? (
        <div className="absolute right-4 bottom-5 left-4 z-30 flex justify-center md:left-auto">
          <button
            type="button"
            onClick={() => {
              setSheetState("peek")
            }}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface)] px-5 py-2 text-sm font-semibold text-[var(--gp-ink)] shadow-lg"
          >
            <ChevronUp
              className="h-4 w-4 text-[var(--gp-accent)]"
              aria-hidden="true"
            />
            Prikaži pregled parcele {activeParcelNumber}
          </button>
        </div>
      ) : null}

      {/* Responsive 5-Second Aha! Inspector: Mobile Bottom Sheet / Desktop Floating Side Card */}
      {sheetState !== "closed" ? (
        <aside
          aria-label="Pregled parcele"
          className={`gp-sheet fixed inset-x-0 bottom-0 z-30 flex flex-col rounded-t-3xl border-t border-[var(--gp-line)] bg-[var(--gp-surface)] shadow-2xl transition-all md:absolute md:inset-x-auto md:top-24 md:right-4 md:bottom-4 md:w-[400px] md:rounded-2xl md:border ${
            sheetState === "expanded"
              ? "max-h-[82dvh]"
              : "max-h-[46dvh] md:max-h-[calc(100dvh-7rem)]"
          }`}
          style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        >
          {/* Mobile drag/expand handle */}
          <div className="flex items-center justify-between border-b border-[var(--gp-line)] px-4 py-2.5 md:hidden">
            <button
              type="button"
              onClick={() => {
                setSheetState((prev) =>
                  prev === "expanded" ? "peek" : "expanded"
                )
              }}
              aria-label={
                sheetState === "expanded" ? "Strni kartico" : "Razširi kartico"
              }
              className="flex flex-1 items-center justify-center gap-1.5 py-1 text-xs font-medium text-[var(--gp-ink-muted)]"
            >
              <span className="h-1 w-10 rounded-full bg-[var(--gp-line-control)]/40" />
              {sheetState === "expanded" ? (
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setSheetState("closed")
              }}
              aria-label="Zapri pregled parcele"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--gp-ink-muted)] hover:bg-[var(--gp-surface-muted)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-4 overflow-y-auto p-4 sm:p-5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-mono text-xs text-[var(--gp-ink-muted)]">
                  {activeKoId
                    ? `k.o. ${activeKoName ?? String(activeKoId)} (${String(activeKoId)})`
                    : customSelection?.label}
                </p>
                <h1 className="text-lg font-extrabold text-[var(--gp-ink)] sm:text-xl">
                  {activeParcelNumber ? (
                    <>
                      Parcela{" "}
                      <span className="gp-num">{activeParcelNumber}</span>
                    </>
                  ) : (
                    (customSelection?.label ?? "Izbrana lokacija")
                  )}
                </h1>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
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
                <button
                  type="button"
                  onClick={() => {
                    setSheetState("closed")
                  }}
                  aria-label="Zapri pregled parcele"
                  className="hidden h-7 w-7 items-center justify-center rounded-full text-[var(--gp-ink-muted)] hover:bg-[var(--gp-surface-muted)] md:inline-flex"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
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

            {/* STAVBE vs STAVBE_OBRIS & DOF025 controls */}
            <div className="space-y-2 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--gp-ink)]">
                  Sloj stavb na DOF025
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setShowStavbeObris((prev) => !prev)
                  }}
                  aria-pressed={showStavbeObris}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-3 py-1 text-xs font-semibold text-[var(--gp-ink)]"
                >
                  <Layers
                    className="h-3.5 w-3.5 text-[var(--gp-accent)]"
                    aria-hidden="true"
                  />
                  {showStavbeObris ? "STAVBE + OBRIS" : "Samo STAVBE"}
                </button>
              </div>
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
                      {epoch === "2021_2023" ? "DOF025" : epoch}
                    </button>
                  )
                )}
              </div>
            </div>

            {/* NRP Split */}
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
                        idx === 0
                          ? "var(--gp-accent)"
                          : "var(--gp-line-control)",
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

            <div className="space-y-1.5 rounded-xl border border-dashed border-[var(--gp-line-control)] bg-[var(--gp-surface-muted)] p-3">
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--gp-ink)]">
                <Lock
                  className="h-3.5 w-3.5 text-[var(--gp-accent)]"
                  aria-hidden="true"
                />
                Zaklenjeni podatki v poročilu o nepremičnini
              </p>
              <p className="text-xs text-[var(--gp-ink-muted)]">
                GZ-1C časovni pogoj, mnenjedajalci, komunalna infrastruktura
                ZKGJI in georeferenciran DXF (EPSG:3794).
              </p>
            </div>

            {/* One-tap action buttons */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <Link
                href={povzetekHref}
                className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-3 py-2 text-center text-xs font-semibold text-[var(--gp-ink)] transition hover:bg-[var(--gp-bg)] sm:text-sm"
              >
                Povzetek
              </Link>
              <a
                href={pdfHref}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-3 py-2 text-center text-xs font-semibold text-[var(--gp-ink)] transition hover:bg-[var(--gp-bg)] sm:text-sm"
              >
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                PDF (brezplačno)
              </a>
              <Link
                href={analizaHref}
                className="col-span-2 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[var(--gp-accent-strong)] px-4 py-2.5 text-center text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)]"
              >
                Celotna analiza / DXF
              </Link>
            </div>
          </div>
        </aside>
      ) : null}
    </div>
  )
}
