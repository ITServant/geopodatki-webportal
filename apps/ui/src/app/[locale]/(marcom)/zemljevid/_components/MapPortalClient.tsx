"use client"

import {
  PRIMER_PRIKAZA_PARCELS,
  type ParcelSummaryV1,
} from "@itservant/mod-cadastre"
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  FileText,
  Layers,
  Lock,
  MapPin,
  X,
} from "lucide-react"
import {
  addProtocol,
  Map as MapLibreMap,
  setWorkerUrl,
  type MapMouseEvent,
} from "maplibre-gl"
import { useSearchParams } from "next/navigation"
import { Protocol } from "pmtiles"
import { useCallback, useEffect, useRef, useState } from "react"

import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import {
  AddressOmnibox,
  type OmniboxSuggestion,
} from "@/components/search/AddressOmnibox"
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

interface PendingLocation {
  label: string
  coords: [number, number] | null
}

let pmtilesRegistered = false

function ensurePmtilesProtocol(): void {
  if (pmtilesRegistered || typeof window === "undefined") return
  try {
    setWorkerUrl("/maplibre-gl-worker.mjs")
    const protocol = new Protocol()
    addProtocol("pmtiles", protocol.tile)
    pmtilesRegistered = true
  } catch {
    // Protocol already registered in HMR
  }
}

function toApproxD96(lon: number, lat: number): [number, number] {
  const x = Math.round(500_000 + (lon - 15) * 77_300)
  const y = Math.round(101_000 + (lat - 46.05) * 111_150)

  return [x, y]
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

function findSampleParcel(
  koId: number,
  parcelNumber: string
): ParcelSummaryV1 | null {
  const normalized = parcelNumber.includes("/")
    ? parcelNumber
    : parcelNumber.replaceAll("-", "/")

  return (
    PRIMER_PRIKAZA_PARCELS.find(
      (p) =>
        p.koId === koId &&
        (p.parcelNumber === parcelNumber || p.parcelNumber === normalized)
    ) ?? null
  )
}

export function MapPortalClient({
  dofArchiveEnabled,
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
  const hasExplicitCoords =
    Number.isFinite(initialLon) &&
    Number.isFinite(initialLat) &&
    initialLon !== 0 &&
    initialLat !== 0
  const initialSample =
    Number.isSafeInteger(initialKo) && initialSt
      ? findSampleParcel(initialKo, initialSt)
      : null

  const [isMapMoving, setIsMapMoving] = useState(false)
  const [matchedParcel, setMatchedParcel] = useState<ParcelSummaryV1 | null>(
    initialSample
  )
  const [pendingLocation, setPendingLocation] =
    useState<PendingLocation | null>(() => {
      if (initialSample) return null
      if (initialQuery || hasExplicitCoords) {
        return {
          label: initialQuery || "Izbrana lokacija",
          coords: hasExplicitCoords ? toWgs84([initialLon, initialLat]) : null,
        }
      }

      return null
    })
  const [showStavbeObris, setShowStavbeObris] = useState(true)
  const [dofEpoch, setDofEpoch] = useState<DofEpochKey>("2021_2023")
  const [sheetState, setSheetState] = useState<"peek" | "expanded" | "closed">(
    initialSample || initialQuery || hasExplicitCoords ? "peek" : "closed"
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

  const selectSampleParcel = useCallback(
    (parcel: ParcelSummaryV1, coords?: [number, number] | null) => {
      setMatchedParcel(parcel)
      setPendingLocation(null)
      flyToCoordinates(coords ?? parcel.centroidD96TM, 16.5)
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
        const sample = findSampleParcel(item.koId, item.parcelNumber)
        if (sample) {
          selectSampleParcel(sample, item.centroid)

          return
        }
      }
      setMatchedParcel(null)
      setPendingLocation({
        label: item.addressLabel,
        coords: item.centroid ? toWgs84(item.centroid) : null,
      })
      setSheetState("peek")
    },
    [flyToCoordinates, selectSampleParcel]
  )

  const resetToWelcome = useCallback(() => {
    setMatchedParcel(null)
    setPendingLocation(null)
    setSheetState("closed")
    mapRef.current?.fitBounds(SLOVENIA_BOUNDS, { padding: 28 })
  }, [])

  useEffect(() => {
    const container = mapContainerRef.current
    if (!container || mapRef.current) return

    ensurePmtilesProtocol()

    const tilesBaseUrl = process.env.NEXT_PUBLIC_TILES_BASE_URL?.trim()
    const glyphsUrl = process.env.NEXT_PUBLIC_MAP_GLYPHS_URL?.trim()
    const tokens = readMapThemeTokens()

    const map = new MapLibreMap({
      container,
      style: buildOpenMapTilesStyle(tilesBaseUrl, glyphsUrl, tokens),
      ...(hasExplicitCoords
        ? { center: toWgs84([initialLon, initialLat]), zoom: 16.5 }
        : initialSample
          ? { center: toWgs84(initialSample.centroidD96TM), zoom: 16 }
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
        const found = findSampleParcel(koProp, stProp)
        if (found) {
          selectSampleParcel(found)

          return
        }
      }
      setMatchedParcel(null)
      setPendingLocation({
        label: "Izbrana točka na zemljevidu",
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
    hasExplicitCoords,
    initialLat,
    initialLon,
    initialSample,
    selectSampleParcel,
  ])

  const renderInspectorContent = () => {
    if (matchedParcel) {
      const badge = boundaryBadgeText(matchedParcel.boundaryStatus)
      const selectedEpochUnavailable =
        dofEpoch !== "2021_2023" && !dofArchiveEnabled
      const urlParcelSlug = matchedParcel.parcelNumber.replaceAll("/", "-")
      const povzetekHref = `/povzetek/${String(matchedParcel.koId)}/${encodeURIComponent(urlParcelSlug)}`
      const pdfHref = `${povzetekHref}/pdf`
      const analizaHref = `/analiza/${String(matchedParcel.koId)}/${encodeURIComponent(urlParcelSlug)}`

      return (
        <div className="space-y-4">
          <button
            type="button"
            onClick={resetToWelcome}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--gp-ink-muted)] transition hover:text-[var(--gp-accent)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Nazaj na splošni pregled
          </button>

          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate font-mono text-xs text-[var(--gp-ink-muted)]">
                k.o. {matchedParcel.koName} ({String(matchedParcel.koId)}) ·{" "}
                {matchedParcel.municipality}
              </p>
              <h2 className="text-lg font-extrabold text-[var(--gp-ink)]">
                Parcela{" "}
                <span className="gp-num">{matchedParcel.parcelNumber}</span>
              </h2>
            </div>

            <span
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold"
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
                {formatAreaM2(matchedParcel.areaOfficialM2)}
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

          <div className="space-y-2">
            <p className="text-xs font-semibold text-[var(--gp-ink-muted)] uppercase">
              Namenska raba (NRP)
            </p>
            <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[var(--gp-surface-muted)]">
              {matchedParcel.nrpSplit.map((seg, idx) => (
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
              {matchedParcel.nrpSplit.map((seg) => (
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
              GZ-1C časovni pogoj, mnenjedajalci, komunalna infrastruktura ZKGJI
              in georeferenciran DXF (EPSG:3794). Cena je končna. Nismo
              zavezanci za DDV.
            </p>
          </div>

          <div className="flex flex-col gap-2 pt-1">
            <Link
              href={povzetekHref}
              className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-3 py-2 text-center text-sm font-semibold text-[var(--gp-ink)] transition hover:bg-[var(--gp-bg)]"
            >
              Odprite povzetek (brezplačno)
            </Link>
            <a
              href={pdfHref}
              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-3 py-2 text-center text-sm font-semibold text-[var(--gp-ink)] transition hover:bg-[var(--gp-bg)]"
            >
              <FileText className="h-4 w-4" aria-hidden="true" />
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
      )
    }

    if (pendingLocation) {
      const d96 = pendingLocation.coords
        ? toApproxD96(pendingLocation.coords[0], pendingLocation.coords[1])
        : null

      return (
        <div className="space-y-4">
          <button
            type="button"
            onClick={resetToWelcome}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--gp-ink-muted)] transition hover:text-[var(--gp-accent)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Nazaj na splošni pregled
          </button>

          <div className="space-y-1">
            <p className="inline-flex items-center gap-1.5 font-mono text-xs text-[var(--gp-accent)]">
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
              Izbrana lokacija
            </p>
            <h2 className="text-base font-bold text-[var(--gp-ink)]">
              {pendingLocation.label}
            </h2>
          </div>

          {pendingLocation.coords ? (
            <div className="grid grid-cols-2 gap-3 rounded-xl bg-[var(--gp-surface-muted)] p-3 text-xs">
              <div>
                <p className="text-[var(--gp-ink-muted)]">WGS84 (S, V)</p>
                <p className="gp-num mt-0.5 font-mono font-semibold text-[var(--gp-ink)]">
                  {pendingLocation.coords[1].toFixed(5)}°,{" "}
                  {pendingLocation.coords[0].toFixed(5)}°
                </p>
              </div>
              {d96 ? (
                <div>
                  <p className="text-[var(--gp-ink-muted)]">
                    Pribl. D96/TM (EPSG:3794)
                  </p>
                  <p className="gp-num mt-0.5 font-mono font-semibold text-[var(--gp-ink)]">
                    E {String(d96[0])} · N {String(d96[1])}
                  </p>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3.5 text-sm text-[var(--gp-ink-muted)]">
            Podatki katastra za to lokacijo se še nalagajo — oglejte si vzorčni
            primer ali preverite koordinate.
          </div>

          <div className="flex flex-col gap-2">
            <Link
              href="/povzetek/1736/412-5"
              className="inline-flex min-h-[42px] items-center justify-center rounded-xl bg-[var(--gp-accent-strong)] px-4 py-2 text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)]"
            >
              Oglejte si vzorčni primer (k.o. Vič, 412/5)
            </Link>
            <button
              type="button"
              onClick={() => {
                const sample = PRIMER_PRIKAZA_PARCELS[0]
                if (sample) {
                  selectSampleParcel(sample)
                }
              }}
              className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-4 py-2 text-xs font-semibold text-[var(--gp-ink)] transition hover:bg-[var(--gp-surface-muted)]"
            >
              Prikažite vzorčno parcelo na zemljevidu
            </button>
          </div>
        </div>
      )
    }

    return (
      <div className="space-y-5">
        <div className="space-y-2">
          <h1 className="text-xl font-extrabold tracking-tight text-[var(--gp-ink)]">
            Kataster, namenska raba in GZ-1C na enem mestu
          </h1>
          <p className="text-sm leading-relaxed text-[var(--gp-ink-muted)]">
            Vnesite slovenski naslov, kraj ali številko parcele — ali tapnite
            neposredno na zemljevid. Poznavanje katastrske občine vnaprej ni
            potrebno.
          </p>
        </div>

        <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-4">
          <p className="flex items-center gap-2 text-sm font-semibold text-[var(--gp-ink)]">
            <Compass
              className="h-4 w-4 shrink-0 text-[var(--gp-accent)]"
              aria-hidden="true"
            />
            Brezplačni podatki brez registracije
          </p>
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--gp-ink-muted)]">
            Vpogled v urejenost meje, površino, namensko rabo (NRP) in
            informativni PDF povzetek so na voljo takoj, brez prijave ali
            naročnine.
          </p>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-semibold text-[var(--gp-ink-muted)] uppercase">
            Vzorčni primeri za hiter preizkus
          </p>
          <div className="grid gap-2">
            {PRIMER_PRIKAZA_PARCELS.slice(0, 2).map((p) => (
              <button
                key={p.eid}
                type="button"
                onClick={() => {
                  selectSampleParcel(p)
                }}
                className="flex items-center justify-between rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] px-3.5 py-2.5 text-left transition hover:border-[var(--gp-accent)]"
              >
                <div>
                  <p className="text-sm font-semibold text-[var(--gp-ink)]">
                    k.o. {p.koName} ({String(p.koId)}) · {p.parcelNumber}
                  </p>
                  <p className="gp-num text-xs text-[var(--gp-ink-muted)]">
                    {p.municipality} · {formatAreaM2(p.areaOfficialM2)}
                  </p>
                </div>
                <span className="text-xs font-semibold text-[var(--gp-accent)]">
                  Prikaži
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div
      data-map-moving={isMapMoving ? "true" : "false"}
      className="flex h-dvh w-full flex-col overflow-hidden bg-[var(--gp-bg)] text-[var(--gp-ink)]"
    >
      <MarcomHeader />

      <div className="relative flex min-h-0 flex-1 flex-col md:flex-row">
        {/* Desktop Left Drawer (400px) */}
        <aside
          aria-label="Iskalnik in pregled lokacije"
          className="hidden md:flex md:w-[400px] md:shrink-0 md:flex-col md:border-r md:border-[var(--gp-line)] md:bg-[var(--gp-surface)]"
        >
          <div className="relative z-30 border-b border-[var(--gp-line)] p-4">
            <AddressOmnibox
              mode="map"
              initialQuery={initialQuery}
              onSelectSuggestion={handleSelectSuggestion}
              onSubmitQuery={(q) => {
                setMatchedParcel(null)
                setPendingLocation({ label: q, coords: null })
                setSheetState("peek")
              }}
            />
          </div>
          <div className="flex-1 overflow-y-auto p-5">
            {renderInspectorContent()}
          </div>
        </aside>

        {/* Map Canvas */}
        <main className="relative min-h-0 flex-1">
          <div
            ref={mapContainerRef}
            className="absolute inset-0 h-full w-full"
            aria-label="Interaktivni katastrski zemljevid Slovenije"
          />

          {/* Mobile Floating Search Pill */}
          <div className="absolute top-3 right-3 left-3 z-30 md:hidden">
            <AddressOmnibox
              mode="map"
              initialQuery={initialQuery}
              onSelectSuggestion={handleSelectSuggestion}
              onSubmitQuery={(q) => {
                setMatchedParcel(null)
                setPendingLocation({ label: q, coords: null })
                setSheetState("peek")
              }}
            />
          </div>

          {/* Mobile Reopen Button when sheet is closed */}
          {sheetState === "closed" ? (
            <div className="absolute right-4 bottom-5 left-4 z-30 flex justify-center md:hidden">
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
                Odprite pregled
              </button>
            </div>
          ) : null}

          {/* Mobile 3-State Bottom Sheet */}
          {sheetState !== "closed" ? (
            <aside
              aria-label="Mobilni pregled parcele"
              className={`gp-sheet fixed inset-x-0 bottom-0 z-30 flex flex-col rounded-t-3xl border-t border-[var(--gp-line)] bg-[var(--gp-surface)] shadow-2xl transition-all md:hidden ${
                sheetState === "expanded" ? "max-h-[80dvh]" : "max-h-[46dvh]"
              }`}
              style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
            >
              <div className="flex items-center justify-between border-b border-[var(--gp-line)] px-4 py-2">
                <button
                  type="button"
                  onClick={() => {
                    setSheetState((prev) =>
                      prev === "expanded" ? "peek" : "expanded"
                    )
                  }}
                  aria-label={
                    sheetState === "expanded"
                      ? "Strni kartico"
                      : "Razširi kartico"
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
                  aria-label="Zapri pregled"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--gp-ink-muted)] hover:bg-[var(--gp-surface-muted)]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <div className="overflow-y-auto p-4">
                {renderInspectorContent()}
              </div>
            </aside>
          ) : null}
        </main>
      </div>
    </div>
  )
}
