"use client"

import { ChevronDown, ChevronUp, Layers } from "lucide-react"
import { useState, useSyncExternalStore } from "react"

import type { MapMode } from "./map-style"

function subscribeSmMedia(cb: () => void) {
  const mq = window.matchMedia("(min-width: 640px)")
  mq.addEventListener("change", cb)

  return () => mq.removeEventListener("change", cb)
}

function getSmMediaSnapshot() {
  return window.matchMedia("(min-width: 640px)").matches
}

function getSmMediaServerSnapshot() {
  return false
}

export interface ActiveDrsvOverlaysState {
  flood: boolean
  vvo: boolean
  landslide: boolean
  seismic: boolean
}

interface LegendSwatch {
  label: string
  color: string
  borderColor?: string
  dashed?: boolean
}

interface LegendSection {
  title: string
  items: LegendSwatch[]
}

const MODE_LEGENDS: Record<MapMode, LegendSection> = {
  kataster: {
    title: "Kataster nepremičnin",
    items: [
      {
        label: "Parcelna meja",
        color: "transparent",
        borderColor: "var(--gp-line-control)",
      },
      {
        label: "Izbrana parcela",
        color: "color-mix(in srgb, var(--gp-accent) 22%, transparent)",
        borderColor: "var(--gp-accent)",
      },
      {
        label: "Evidentirana stavba",
        color: "var(--gp-map-building-fill)",
        borderColor: "var(--gp-line-control)",
      },
      {
        label: "Največji včrtani pravokotnik",
        color: "color-mix(in srgb, var(--gp-status-ok) 20%, transparent)",
        borderColor: "var(--gp-status-ok)",
        dashed: true,
      },
    ],
  },
  ortofoto: {
    title: "Letalski posnetek (DOF025)",
    items: [
      {
        label: "Izbrana parcela",
        color: "color-mix(in srgb, var(--gp-accent) 22%, transparent)",
        borderColor: "var(--gp-accent)",
      },
      {
        label: "Evidentirana stavba",
        color: "var(--gp-map-building-fill)",
        borderColor: "var(--gp-accent)",
      },
      {
        label: "Parcelne meje katastra",
        color: "transparent",
        borderColor: "var(--gp-line-control)",
      },
    ],
  },
  namenska: {
    title: "Namenska raba prostora (NRP)",
    items: [
      {
        label: "Stanovanjsko / stavbno",
        color: "var(--gp-map-nrp-residential)",
        borderColor: "var(--gp-line-control)",
      },
      {
        label: "Kmetijsko zemljišče",
        color: "var(--gp-map-nrp-agri)",
        borderColor: "var(--gp-line-control)",
      },
      {
        label: "Gozdno zemljišče",
        color: "var(--gp-map-forest)",
        borderColor: "var(--gp-line-control)",
      },
      {
        label: "Mešano / prometno",
        color: "var(--gp-map-nrp-road)",
        borderColor: "var(--gp-line-control)",
      },
    ],
  },
  omejitve: {
    title: "Varstvene omejitve in meje",
    items: [
      {
        label: "Neurejena meja / preverjanje",
        color: "transparent",
        borderColor: "var(--gp-status-warn)",
        dashed: true,
      },
      {
        label: "Kulturna dediščina — eVRD",
        color: "color-mix(in srgb, var(--gp-accent) 20%, transparent)",
        borderColor: "var(--gp-accent)",
        dashed: true,
      },
      {
        label: "Vodna in varovalna območja",
        color: "var(--gp-map-water)",
        borderColor: "var(--gp-line-control)",
      },
    ],
  },
}

const OVERLAY_LEGENDS: {
  key: keyof ActiveDrsvOverlaysState
  section: LegendSection
}[] = [
  {
    key: "flood",
    section: {
      title: "Poplavna nevarnost DRSV",
      items: [
        { label: "Majhna (Q500)", color: "#93C5FD" },
        { label: "Srednja (Q100)", color: "#3B82F6" },
        { label: "Velika (Q10)", color: "#1D4ED8" },
      ],
    },
  },
  {
    key: "vvo",
    section: {
      title: "Vodovarstvena območja (VVO)",
      items: [
        { label: "VVO I (najožje)", color: "#0F766E" },
        { label: "VVO II (ožje)", color: "#0D9488" },
        { label: "VVO III (širše)", color: "#5EEAD4" },
      ],
    },
  },
  {
    key: "landslide",
    section: {
      title: "Plazovitost GeoZS",
      items: [
        { label: "Majhna", color: "#E9D5FF" },
        { label: "Srednja", color: "#C084FC" },
        { label: "Velika", color: "#9333EA" },
        { label: "Zelo velika", color: "#581C87" },
      ],
    },
  },
  {
    key: "seismic",
    section: {
      title: "Potresna nevarnost ARSO",
      items: [
        { label: "< 0,10 g", color: "#FEF9C3" },
        { label: "0,10–0,15 g", color: "#FDE047" },
        { label: "0,15–0,20 g", color: "#FB923C" },
        { label: "0,20–0,25 g", color: "#EF4444" },
        { label: "≥ 0,25 g", color: "#991B1B" },
      ],
    },
  },
]

interface MapLayerLegendProps {
  mapMode: MapMode
  activeDrsvOverlays: ActiveDrsvOverlaysState
  hiddenOnMobile?: boolean
  embedded?: boolean
}

export function MapLayerLegend({
  mapMode,
  activeDrsvOverlays,
  hiddenOnMobile = false,
  embedded = false,
}: MapLayerLegendProps) {
  const isSmUp = useSyncExternalStore(
    subscribeSmMedia,
    getSmMediaSnapshot,
    getSmMediaServerSnapshot
  )
  const [userToggle, setUserToggle] = useState<boolean | null>(null)
  const isOpen = userToggle ?? isSmUp

  const activeOverlays = OVERLAY_LEGENDS.filter(
    (entry) => activeDrsvOverlays[entry.key]
  )
  const sections: LegendSection[] = [
    MODE_LEGENDS[mapMode],
    ...activeOverlays.map((entry) => entry.section),
  ]

  const positionClass = embedded
    ? "relative ml-auto w-fit max-w-full sm:max-w-[320px]"
    : "absolute right-4 bottom-12 z-20 max-w-[min(320px,calc(100vw-2rem))]"

  return (
    <div
      className={`gp-map-overlay pointer-events-auto rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)]/95 text-xs shadow-md backdrop-blur-md ${positionClass} ${
        hiddenOnMobile ? "hidden md:block" : ""
      }`}
    >
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => {
          setUserToggle(!isOpen)
        }}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 font-semibold whitespace-nowrap text-[var(--gp-ink)] hover:text-[var(--gp-accent)]"
      >
        <span className="inline-flex items-center gap-1.5">
          <Layers
            className="h-3.5 w-3.5 text-[var(--gp-accent)]"
            aria-hidden="true"
          />
          Legenda slojev
        </span>
        {isOpen ? (
          <ChevronDown
            className="h-3.5 w-3.5 text-[var(--gp-ink-muted)]"
            aria-hidden="true"
          />
        ) : (
          <ChevronUp
            className="h-3.5 w-3.5 text-[var(--gp-ink-muted)]"
            aria-hidden="true"
          />
        )}
      </button>

      {isOpen ? (
        <div className="max-h-72 space-y-2.5 overflow-y-auto border-t border-[var(--gp-line)] px-3 py-2.5">
          {sections.map((section) => (
            <div key={section.title} className="space-y-1.5">
              <p className="text-[11px] font-semibold tracking-wide text-[var(--gp-ink-muted)] uppercase">
                {section.title}
              </p>
              <div className="flex flex-wrap gap-x-3 gap-y-1.5">
                {section.items.map((item) => (
                  <span
                    key={item.label}
                    className="inline-flex items-center gap-1.5 text-[11px] text-[var(--gp-ink)]"
                  >
                    <span
                      className="h-3 w-3 shrink-0 rounded-sm"
                      style={{
                        backgroundColor: item.color,
                        border: item.borderColor
                          ? `1.5px ${item.dashed ? "dashed" : "solid"} ${item.borderColor}`
                          : "1px solid var(--gp-line-control)",
                      }}
                      aria-hidden="true"
                    />
                    {item.label}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}
