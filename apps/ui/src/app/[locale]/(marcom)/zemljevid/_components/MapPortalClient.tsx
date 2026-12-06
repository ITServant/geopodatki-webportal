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
  Compass,
  FileText,
  Layers,
  Lock,
  Wrench,
  X,
} from "lucide-react"
import {
  addProtocol,
  Map as MapLibreMap,
  type MapMouseEvent,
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

import {
  applyMapThemeTokens,
  buildOpenMapTilesStyle,
  readMapThemeTokens,
  SLOVENIA_BOUNDS,
  toWgs84,
} from "./map-style"

type DofEpochKey = "1997_2001" | "2006" | "2021_2023"

interface CustomLocation {
  label: string
  koId: number | null
  koName: string | null
  parcelNumber: string | null
  coords: [number, number] | null
}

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

const ADVANCED_TOOLS = [
  { href: "/iskalnik", label: "Napredni iskalnik" },
  { href: "/izracun", label: "Izračun donosnosti" },
  { href: "/partnerji", label: "Partnerji" },
  { href: "/pravno", label: "Pravno in viri" },
  { href: "/api-docs", label: "API dokumentacija" },
] as const

export function MapPortalClient({
  dofArchiveEnabled,
  showIntroBanner = true,
}: {
  readonly dofArchiveEnabled: boolean
  readonly showIntroBanner?: boolean
}) {
  const searchParams = useSearchParams()
  const mapContainerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<MapLibreMap | null>(null)

  const initialQuery = searchParams.get("q") ?? ""
  const initialKo = Number(searchParams.get("ko") ?? "")
  const initialSt = searchParams.get("st") ?? ""
  const initialLat = Number(searchParams.get("lat") ?? "")
  const initialLon = Number(searchParams.get("lon") ?? "")
  const hasExplicitTarget =
    (Number.isFinite(initialLon) &&
      Number.isFinite(initialLat) &&
      initialLon !== 0 &&
      initialLat !== 0) ||
    (Number.isSafeInteger(initialKo) && Boolean(initialSt))

  const [isMapMoving, setIsMapMoving] = useState(false)
  const [introVisible, setIntroVisible] = useState(
    showIntroBanner && !hasExplicitTarget
  )
  const [toolsOpen, setToolsOpen] = useState(false)
  const [selectedParcel, setSelectedParcel] = useState<ParcelSummaryV1>(() => {
    if (Number.isSafeInteger(initialKo) && initialSt) {
      const found = PRIMER_PRIKAZA_PARCELS.find(
        (p) => p.koId === initialKo && p.parcelNumber === initialSt
      )
      if (found) return found
    }

    return PRIMER_PRIKAZA_PARCELS[0]!
  })
  const [customSelection, setCustomSelection] = useState<CustomLocation | null>(
    () => {
      if (initialQuery && (!Number.isSafeInteger(initialKo) || !initialSt)) {
        return {
          label: initialQuery,
          koId: Number.isSafeInteger(initialKo) ? initialKo : null,
          koName: null,
          parcelNumber: initialSt || null,
          coords:
            Number.isFinite(initialLon) &&
            Number.isFinite(initialLat) &&
            initialLon !== 0 &&
            initialLat !== 0
              ? toWgs84([initialLon, initialLat])
              : null,
        }
      }

      return null
    }
  )
  const [showStavbeObris, setShowStavbeObris] = useState(true)
  const [dofEpoch, setDofEpoch] = useState<DofEpochKey>("2021_2023")
  const [sheetState, setSheetState] = useState<"peek" | "expanded" | "closed">(
    hasExplicitTarget ? "peek" : "closed"
  )

  const flyToCoordinates = useCallback(
    (coords: [number, number], zoom = 16.5) => {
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
    (
      ko: number,
      st: string,
      label?: string,
      coords?: [number, number] | null
    ) => {
      setIntroVisible(false)
      const match = PRIMER_PRIKAZA_PARCELS.find(
        (p) => p.koId === ko && p.parcelNumber === st
      )
      if (match) {
        setSelectedParcel(match)
        setCustomSelection(null)
        flyToCoordinates(coords ?? match.centroidD96TM, 16.5)
      } else {
        setCustomSelection({
          label: label ?? `Parcela ${st}`,
          koId: ko,
          koName: null,
          parcelNumber: st,
          coords: coords ? toWgs84(coords) : null,
        })
        if (coords) {
          flyToCoordinates(coords, 16.5)
        }
      }
      setSheetState("peek")
    },
    [flyToCoordinates]
  )

  const handleSelectSuggestion = useCallback(
    (item: OmniboxSuggestion) => {
      setIntroVisible(false)
      if (item.centroid) {
        flyToCoordinates(item.centroid, 16.5)
      }
      if (item.koId !== null && item.parcelNumber) {
        selectByKoSt(
          item.koId,
          item.parcelNumber,
          item.addressLabel,
          item.centroid
        )

        return
      }
      setCustomSelection({
        label: item.addressLabel,
        koId: item.koId,
        koName: item.koName,
        parcelNumber: item.parcelNumber,
        coords: item.centroid ? toWgs84(item.centroid) : null,
      })
      setSheetState("peek")
    },
    [flyToCoordinates, selectByKoSt]
  )

  useEffect(() => {
    const container = mapContainerRef.current
    if (!container || mapRef.current) return

    ensurePmtilesProtocol()

    const tilesBaseUrl = process.env.NEXT_PUBLIC_TILES_BASE_URL?.trim()
    const glyphsUrl = process.env.NEXT_PUBLIC_MAP_GLYPHS_URL?.trim()
    const tokens = readMapThemeTokens()

    const hasTargetCoords =
      Number.isFinite(initialLon) &&
      Number.isFinite(initialLat) &&
      initialLon !== 0 &&
      initialLat !== 0

    const map = new MapLibreMap({
      container,
      style: buildOpenMapTilesStyle(tilesBaseUrl, glyphsUrl, tokens),
      ...(hasTargetCoords
        ? { center: toWgs84([initialLon, initialLat]), zoom: 16.5 }
        : hasExplicitTarget
          ? { center: toWgs84(selectedParcel.centroidD96TM), zoom: 16 }
          : { bounds: SLOVENIA_BOUNDS, fitBoundsOptions: { padding: 28 } }),
    })

    map.on("error", () => {
      // Keep interactive fallback canvas resilient if remote tiles are unavailable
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

        return
      }
      setIntroVisible(false)
      setCustomSelection({
        label: `Lokacija (${e.lngLat.lat.toFixed(5)}° S, ${e.lngLat.lng.toFixed(5)}° V)`,
        koId: selectedParcel.koId,
        koName: selectedParcel.koName,
        parcelNumber: selectedParcel.parcelNumber,
        coords: [e.lngLat.lng, e.lngLat.lat],
      })
      setSheetState("peek")
    })

    mapRef.current = map

    const observer = new MutationObserver(() => {
      if (!mapRef.current) return
      applyMapThemeTokens(mapRef.current, readMapThemeTokens())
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
  }, [
    hasExplicitTarget,
    initialLat,
    initialLon,
    selectByKoSt,
    selectedParcel.centroidD96TM,
    selectedParcel.koId,
    selectedParcel.koName,
    selectedParcel.parcelNumber,
  ])

  const activeKoId = customSelection?.koId ?? selectedParcel.koId
  const activeParcelNumber =
    customSelection?.parcelNumber ?? selectedParcel.parcelNumber
  const activeKoName = customSelection?.koName ?? selectedParcel.koName
  const badge = boundaryBadgeText(selectedParcel.boundaryStatus)
  const selectedEpochUnavailable =
    dofEpoch !== "2021_2023" && !dofArchiveEnabled

  const urlParcelSlug = (
    activeParcelNumber ?? selectedParcel.parcelNumber
  ).replaceAll("/", "-")
  const povzetekHref = `/povzetek/${String(activeKoId ?? selectedParcel.koId)}/${encodeURIComponent(urlParcelSlug)}`
  const pdfHref = `${povzetekHref}/pdf`
  const analizaHref = `/analiza/${String(activeKoId ?? selectedParcel.koId)}/${encodeURIComponent(urlParcelSlug)}`

  return (
    <div
      data-map-moving={isMapMoving ? "true" : "false"}
      className="relative h-dvh w-full overflow-hidden bg-[var(--gp-bg)] text-[var(--gp-ink)]"
    >
      {/* Full-bleed MapLibre canvas */}
      <div
        ref={mapContainerRef}
        className="absolute inset-0 h-full w-full"
        aria-label="Interaktivni katastrski zemljevid Slovenije"
      />

      {/* Floating Top Bar */}
      <header className="pointer-events-none absolute top-3 right-3 left-3 z-30 flex flex-col items-start gap-2 sm:top-4 sm:right-4 sm:left-4">
        <div
          className={`gp-map-overlay pointer-events-auto flex w-full max-w-5xl items-center gap-2 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-nav-bg)] p-1.5 shadow-[var(--gp-nav-shadow)] ${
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
                setIntroVisible(false)
                setCustomSelection({
                  label: q,
                  koId: selectedParcel.koId,
                  koName: selectedParcel.koName,
                  parcelNumber: selectedParcel.parcelNumber,
                  coords: null,
                })
                setSheetState("peek")
              }}
            />
          </div>

          <nav
            aria-label="Glavna navigacija"
            className="hidden items-center gap-3 px-2 text-sm font-medium text-[var(--gp-ink-muted)] md:flex"
          >
            <Link
              href="/cenik"
              className="transition hover:text-[var(--gp-ink)]"
            >
              Cenik
            </Link>
            <Link
              href="/vodnik"
              className="transition hover:text-[var(--gp-ink)]"
            >
              Vodnik
            </Link>
            <div className="relative">
              <button
                type="button"
                aria-expanded={toolsOpen}
                onClick={() => {
                  setToolsOpen((prev) => !prev)
                }}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-medium text-[var(--gp-ink-muted)] transition hover:bg-[var(--gp-surface-muted)] hover:text-[var(--gp-ink)]"
              >
                <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                Napredna orodja
              </button>
              {toolsOpen ? (
                <div className="absolute right-0 z-50 mt-2 w-52 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-1.5 shadow-xl">
                  {ADVANCED_TOOLS.map((tool) => (
                    <Link
                      key={tool.href}
                      href={tool.href}
                      onClick={() => {
                        setToolsOpen(false)
                      }}
                      className="block rounded-lg px-3 py-2 text-sm text-[var(--gp-ink)] transition hover:bg-[var(--gp-surface-muted)]"
                    >
                      {tool.label}
                    </Link>
                  ))}
                </div>
              ) : null}
            </div>
          </nav>

          <div className="shrink-0 pr-0.5">
            <ThemeToggle />
          </div>
        </div>

        {/* Mobile compact nav row */}
        <nav
          aria-label="Hitre povezave"
          className="pointer-events-auto flex flex-wrap items-center gap-1.5 md:hidden"
        >
          <Link
            href="/cenik"
            className="rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface)] px-3 py-1 text-xs font-medium text-[var(--gp-ink)] shadow-sm"
          >
            Cenik
          </Link>
          <Link
            href="/vodnik"
            className="rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface)] px-3 py-1 text-xs font-medium text-[var(--gp-ink)] shadow-sm"
          >
            Vodnik
          </Link>
          <Link
            href="/iskalnik"
            className="rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface)] px-3 py-1 text-xs font-medium text-[var(--gp-ink)] shadow-sm"
          >
            Napredna orodja
          </Link>
        </nav>

        {/* Dismissible first-visit value pill */}
        {introVisible ? (
          <div
            role="status"
            className="pointer-events-auto flex max-w-xl items-center justify-between gap-3 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] px-4 py-2.5 text-xs text-[var(--gp-ink)] shadow-md sm:text-sm"
          >
            <div className="flex items-center gap-2">
              <Compass
                className="h-4 w-4 shrink-0 text-[var(--gp-accent)]"
                aria-hidden="true"
              />
              <span>
                Vnesite naslov ali tapnite parcelo na zemljevidu — brezplačni
                podatki brez registracije.
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setIntroVisible(false)
              }}
              aria-label="Zapri obvestilo"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--gp-ink-muted)] hover:bg-[var(--gp-surface-muted)]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </header>

      {/* Reopen pill when sheet is closed */}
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
            Prikažite primer parcele ({activeParcelNumber})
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
              : "max-h-[48dvh] md:max-h-[calc(100dvh-7rem)]"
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
                  {customSelection?.label ?? (
                    <>
                      Parcela{" "}
                      <span className="gp-num">{activeParcelNumber}</span>
                    </>
                  )}
                </h1>
                {customSelection?.coords ? (
                  <p className="gp-num mt-0.5 font-mono text-[11px] text-[var(--gp-ink-muted)]">
                    WGS84: {customSelection.coords[1].toFixed(5)}°,{" "}
                    {customSelection.coords[0].toFixed(5)}°
                  </p>
                ) : null}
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
                Plačljivi podatki v poročilu o nepremičnini
              </p>
              <p className="text-xs text-[var(--gp-ink-muted)]">
                GZ-1C časovni pogoj, mnenjedajalci, komunalna infrastruktura
                ZKGJI in georeferenciran DXF (EPSG:3794). Cena je končna. Nismo
                zavezanci za DDV.
              </p>
            </div>

            {/* Honest Zero-Login Free Tier + Transparent Paid Action Buttons */}
            <div className="flex flex-col gap-2 pt-1">
              <Link
                href={povzetekHref}
                className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-3 py-2 text-center text-xs font-semibold text-[var(--gp-ink)] transition hover:bg-[var(--gp-bg)] sm:text-sm"
              >
                Odprite povzetek (brezplačno)
              </Link>
              <a
                href={pdfHref}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-3 py-2 text-center text-xs font-semibold text-[var(--gp-ink)] transition hover:bg-[var(--gp-bg)] sm:text-sm"
              >
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                Prenesite PDF (brezplačno, brez prijave)
              </a>
              <Link
                href={analizaHref}
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[var(--gp-accent-strong)] px-4 py-2.5 text-center text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)]"
              >
                Celotna analiza in DXF (od 9,90 €)
              </Link>
            </div>
          </div>
        </aside>
      ) : null}
    </div>
  )
}
