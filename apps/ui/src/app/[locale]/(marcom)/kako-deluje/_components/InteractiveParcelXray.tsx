"use client"

import { motion, MotionConfig } from "framer-motion"
import { ArrowRight } from "lucide-react"
import { useState } from "react"

import { Link } from "@/lib/navigation"
import { trackUmamiEvent } from "@/lib/umami"

export type XrayLayerId = 1 | 2 | 3 | 4 | 5

export type XrayIntentId = "nakup" | "legalizacija" | "gradnja" | "projektanti"

export interface XrayLayerDef {
  id: XrayLayerId
  code: string
  title: string
  source: string
  summary: string
  supportingNote?: string
}

export interface XrayIntentDef {
  id: XrayIntentId
  label: string
  highlightedLayers: readonly XrayLayerId[]
  takeaway: string
  ctaLabel: string
  ctaHref: string
}

export const XRAY_LAYERS: readonly XrayLayerDef[] = [
  {
    id: 1,
    code: "01",
    title: "Kataster in stavbe",
    source: "GURS KN · EID",
    summary:
      "Velikost zemljišča, urejenost meje ter seznam vpisanih stavb in delov stavb (k.o. in parcelna številka).",
  },
  {
    id: 2,
    code: "02",
    title: "LiDAR teren in osončenost",
    source: "ARSO LiDAR · EU JRC PVGIS",
    summary:
      "Podporni sloj reliefa: naklon terena (>15 % / >25 %), višina in okvirni sončni potencial streh.",
    supportingNote:
      "Podporni sloj — dopolnjuje podatke, ne nadomešča geodetskega posnetka terena.",
  },
  {
    id: 3,
    code: "03",
    title: "OPN in namenska raba",
    source: "MNVP PIS · OPN / EUP",
    summary:
      "Namenska raba prostora (NRP), občinski načrt (OPN) in okvirni delež površine, ki jo smete pozidati (FZ / FI).",
  },
  {
    id: 4,
    code: "04",
    title: "Varovanja in mnenjedajalci",
    source: "DRSV · MK eVRD · ARSO · GeoZS",
    summary:
      "Poplavna in vodovarstvena območja, plazovitost, kulturna dediščina, Natura 2000 ter verjetni mnenjedajalci.",
  },
  {
    id: 5,
    code: "05",
    title: "Trg (ETN) in legalizacija",
    source: "GURS ETN · GURS KN / EV · GZ-1 / GZ-1B / GZ-1C",
    summary:
      "Primerljive prodajne cene (ETN, kjer je dovolj poslov), referenčna vrednost in osnovna triaža za legalizacijo.",
  },
] as const

export const XRAY_INTENTS: readonly XrayIntentDef[] = [
  {
    id: "nakup",
    label: "Nakup zemljišča",
    highlightedLayers: [1, 3, 5],
    takeaway:
      "Pred podpisom pogodbe hitro preverite, ali so meje zemljišča urejene, kaj dopušča namenska raba in kakšne so primerljive cene v okolici.",
    ctaLabel: "Preverite svoje zemljišče →",
    ctaHref: "/",
  },
  {
    id: "legalizacija",
    label: "Legalizacija objekta",
    highlightedLayers: [1, 4, 5],
    takeaway:
      "Preverite, ali je stavba že vpisana v kataster nepremičnin, kateri mnenjedajalci so verjetno vključeni in katera pot velja po GZ-1 / GZ-1B.",
    ctaLabel: "Preverite svoje zemljišče →",
    ctaHref: "/legalizacija",
  },
  {
    id: "gradnja",
    label: "Gradnja in sončna energija",
    highlightedLayers: [2, 3, 4],
    takeaway:
      "Uskladite zazidljivost po OPN z varstvenimi režimi in uporabite LiDAR teren kot podporni podatek pri načrtovanju objekta ali strešne sončne elektrarne.",
    ctaLabel: "Preverite svoje zemljišče →",
    ctaHref: "/",
  },
  {
    id: "projektanti",
    label: "Za projektante in geodete",
    highlightedLayers: [1, 2, 3],
    takeaway:
      "Pripravite enotno izhodišče s katastrskimi podatki, podpornim reliefom in namensko rabo za nadaljnje delo v D96/TM (EPSG:3794).",
    ctaLabel: "Preverite svoje zemljišče →",
    ctaHref: "/",
  },
] as const

const GRID_TICKS: readonly [number, number][] = [
  [52, 232],
  [118, 200],
  [180, 174],
  [180, 260],
  [244, 200],
  [308, 232],
]

// Base vertical offsets for the 5 stacked isometric planes (1 = bottom, 5 = top)
const LAYER_BASE_Y: Record<XrayLayerId, number> = {
  1: 112,
  2: 76,
  3: 40,
  4: 4,
  5: -32,
}

export function InteractiveParcelXray() {
  const [activeIntentId, setActiveIntentId] = useState<XrayIntentId>("nakup")
  const [focusedLayerId, setFocusedLayerId] = useState<XrayLayerId | null>(null)

  const activeIntent =
    XRAY_INTENTS.find((item) => item.id === activeIntentId) ?? XRAY_INTENTS[0]!

  const isLayerHighlighted = (id: XrayLayerId): boolean => {
    if (focusedLayerId !== null) return focusedLayerId === id

    return activeIntent.highlightedLayers.includes(id)
  }

  const getLayerOpacity = (id: XrayLayerId): number =>
    isLayerHighlighted(id) ? 1 : 0.28

  const getLayerShiftY = (id: XrayLayerId): number => {
    const base = LAYER_BASE_Y[id]
    if (focusedLayerId === id) return base - 8
    if (
      focusedLayerId === null &&
      activeIntent.highlightedLayers.includes(id)
    ) {
      return base - 4
    }

    return base
  }

  const activeLayerMeta =
    focusedLayerId !== null
      ? (XRAY_LAYERS.find((l) => l.id === focusedLayerId) ?? null)
      : null

  return (
    <MotionConfig reducedMotion="user">
      <div className="space-y-6">
        <style>{`
          @keyframes gp-xray-flow {
            0% { stroke-dashoffset: 180; opacity: 0.35; }
            100% { stroke-dashoffset: 0; opacity: 0.95; }
          }
          @keyframes gp-xray-pulse {
            0%, 100% { opacity: 0.85; transform: scale(1); }
            50% { opacity: 0.35; transform: scale(1.22); }
          }
          .gp-xray-flow {
            stroke-dasharray: 180;
            animation: gp-xray-flow 1.4s ease-out forwards;
          }
          .gp-xray-pulse {
            transform-box: fill-box;
            transform-origin: center;
            animation: gp-xray-pulse 2.8s ease-in-out infinite;
          }
          @media (prefers-reduced-motion: reduce) {
            .gp-xray-flow,
            .gp-xray-pulse {
              animation: none !important;
              stroke-dashoffset: 0 !important;
              opacity: 1 !important;
              transform: none !important;
            }
            .gp-xray-layer {
              transition: none !important;
            }
          }
        `}</style>

        {/* 4 Intent Pills */}
        <div
          role="tablist"
          aria-label="Namen preverjanja zemljišča"
          className="flex flex-wrap gap-2"
        >
          {XRAY_INTENTS.map((intent) => {
            const selected = intent.id === activeIntentId

            return (
              <button
                key={intent.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => {
                  setActiveIntentId(intent.id)
                  setFocusedLayerId(null)
                  trackUmamiEvent("kako_deluje_intent_select", {
                    intent: intent.id,
                  })
                }}
                className={`relative isolate min-h-[44px] overflow-hidden rounded-full border px-4 py-2 text-xs font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--gp-accent)] focus-visible:ring-offset-2 focus-visible:outline-none sm:text-sm ${
                  selected
                    ? "border-[var(--gp-accent)] bg-[var(--gp-accent)] text-[var(--gp-accent-contrast)]"
                    : "border-[var(--gp-line)] bg-[var(--gp-surface)] text-[var(--gp-ink-muted)] hover:border-[var(--gp-accent)] hover:text-[var(--gp-ink)]"
                }`}
              >
                {selected ? (
                  <motion.span
                    layoutId="xray-intent-pill"
                    transition={{ type: "spring", stiffness: 420, damping: 34 }}
                    className="absolute inset-0 z-0 rounded-full bg-[var(--gp-accent)]"
                  />
                ) : null}
                <span className="relative z-10">{intent.label}</span>
              </button>
            )
          })}
        </div>

        {/* Main X-Ray Grid: Architectural Isometric Stack + 5 Interactive Layer Rows */}
        <div className="grid gap-5 overflow-hidden rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-4 sm:gap-6 sm:p-6 lg:grid-cols-12 lg:items-start">
          {/* Left: Isometric 5-Layer Architectural SVG */}
          <div className="min-w-0 lg:sticky lg:top-24 lg:col-span-6">
            <div className="aspect-[360/320] max-h-[300px] w-full overflow-hidden rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] sm:aspect-auto sm:h-[380px] sm:max-h-none">
              <svg
                viewBox="0 0 360 320"
                preserveAspectRatio="xMidYMid meet"
                role="img"
                aria-label="Petplastni izometrični prerez zemljišča: kataster, LiDAR teren, OPN, varovanja ter trg in legalizacija"
                className="block h-full w-full max-w-full"
              >
                <defs>
                  <pattern
                    id="gp-xray-hatch"
                    width="8"
                    height="8"
                    patternTransform="rotate(45 0 0)"
                    patternUnits="userSpaceOnUse"
                  >
                    <line
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="8"
                      stroke="var(--gp-accent)"
                      strokeWidth="1"
                      strokeOpacity="0.22"
                    />
                  </pattern>
                </defs>

                {/* Subtle D96/TM survey grid ticks (+) */}
                <g
                  stroke="var(--gp-line-control)"
                  strokeWidth="1"
                  opacity="0.65"
                >
                  {GRID_TICKS.map(([tx, ty]) => (
                    <g key={`${String(tx)}-${String(ty)}`}>
                      <line x1={tx - 3} y1={ty} x2={tx + 3} y2={ty} />
                      <line x1={tx} y1={ty - 3} x2={tx} y2={ty + 3} />
                    </g>
                  ))}
                </g>

                {/* Vertical datum guide lines */}
                <g
                  stroke="var(--gp-line-control)"
                  strokeWidth="1"
                  strokeDasharray="2 4"
                  opacity="0.55"
                >
                  <line x1="180" y1="60" x2="180" y2="275" />
                  <line x1="88" y1="100" x2="88" y2="255" />
                  <line x1="274" y1="100" x2="274" y2="255" />
                </g>

                {/* Layer 1: Kataster in stavbe */}
                <g
                  className="gp-xray-layer"
                  onClick={() => {
                    setFocusedLayerId((prev) => (prev === 1 ? null : 1))
                  }}
                  style={{
                    opacity: getLayerOpacity(1),
                    transform: `translateY(${String(getLayerShiftY(1))}px)`,
                    transition:
                      "transform 340ms cubic-bezier(0.22, 1, 0.36, 1), opacity 240ms ease",
                    cursor: "pointer",
                  }}
                >
                  <polygon
                    points="180,104 282,142 204,186 84,146"
                    fill="var(--gp-accent-soft)"
                    fillOpacity={isLayerHighlighted(1) ? "0.45" : "0.2"}
                    stroke={
                      isLayerHighlighted(1)
                        ? "var(--gp-accent)"
                        : "var(--gp-line-control)"
                    }
                    strokeWidth={isLayerHighlighted(1) ? "2" : "1.2"}
                  />
                  {[
                    [180, 104],
                    [282, 142],
                    [204, 186],
                    [84, 146],
                  ].map(([cx, cy]) => (
                    <circle
                      key={`l1-${String(cx)}-${String(cy)}`}
                      cx={cx}
                      cy={cy}
                      r="3.2"
                      fill="var(--gp-accent)"
                      stroke="var(--gp-surface)"
                      strokeWidth="1.2"
                    />
                  ))}
                  {/* Building footprint hint */}
                  <polygon
                    points="164,128 212,146 184,162 136,144"
                    fill="var(--gp-accent)"
                    fillOpacity="0.16"
                    stroke="var(--gp-accent-strong)"
                    strokeWidth="1.1"
                  />
                </g>

                {/* Layer 2: LiDAR teren in osončenost */}
                <g
                  className="gp-xray-layer"
                  onClick={() => {
                    setFocusedLayerId((prev) => (prev === 2 ? null : 2))
                  }}
                  style={{
                    opacity: getLayerOpacity(2),
                    transform: `translateY(${String(getLayerShiftY(2))}px)`,
                    transition:
                      "transform 340ms cubic-bezier(0.22, 1, 0.36, 1), opacity 240ms ease",
                    cursor: "pointer",
                  }}
                >
                  <polygon
                    points="180,104 278,140 202,182 88,144"
                    fill="var(--gp-surface)"
                    fillOpacity="0.72"
                    stroke={
                      isLayerHighlighted(2)
                        ? "var(--gp-accent)"
                        : "var(--gp-line-control)"
                    }
                    strokeWidth={isLayerHighlighted(2) ? "1.6" : "1.1"}
                  />
                  {/* Contour lines representing supporting LiDAR relief */}
                  <path
                    d="M 106 146 Q 176 122 256 148"
                    fill="none"
                    stroke="var(--gp-ink-muted)"
                    strokeWidth="1.1"
                    strokeOpacity="0.75"
                  />
                  <path
                    d="M 122 156 Q 182 134 242 156"
                    fill="none"
                    stroke="var(--gp-accent)"
                    strokeWidth="1.2"
                    strokeOpacity="0.75"
                    className="gp-xray-flow"
                  />
                  <path
                    d="M 140 164 Q 188 148 226 164"
                    fill="none"
                    stroke="var(--gp-ink-muted)"
                    strokeWidth="1"
                    strokeOpacity="0.65"
                  />
                </g>

                {/* Layer 3: OPN in namenska raba */}
                <g
                  className="gp-xray-layer"
                  onClick={() => {
                    setFocusedLayerId((prev) => (prev === 3 ? null : 3))
                  }}
                  style={{
                    opacity: getLayerOpacity(3),
                    transform: `translateY(${String(getLayerShiftY(3))}px)`,
                    transition:
                      "transform 340ms cubic-bezier(0.22, 1, 0.36, 1), opacity 240ms ease",
                    cursor: "pointer",
                  }}
                >
                  <polygon
                    points="180,104 278,140 202,182 88,144"
                    fill="url(#gp-xray-hatch)"
                    stroke={
                      isLayerHighlighted(3)
                        ? "var(--gp-accent)"
                        : "var(--gp-line-control)"
                    }
                    strokeWidth={isLayerHighlighted(3) ? "1.8" : "1.1"}
                  />
                  {/* Buildable zone setback box */}
                  <polygon
                    points="180,122 232,141 186,164 134,145"
                    fill="var(--gp-accent)"
                    fillOpacity="0.16"
                    stroke="var(--gp-accent)"
                    strokeWidth="1.3"
                    strokeDasharray="3 2"
                  />
                </g>

                {/* Layer 4: Varovanja in mnenjedajalci */}
                <g
                  className="gp-xray-layer"
                  onClick={() => {
                    setFocusedLayerId((prev) => (prev === 4 ? null : 4))
                  }}
                  style={{
                    opacity: getLayerOpacity(4),
                    transform: `translateY(${String(getLayerShiftY(4))}px)`,
                    transition:
                      "transform 340ms cubic-bezier(0.22, 1, 0.36, 1), opacity 240ms ease",
                    cursor: "pointer",
                  }}
                >
                  <polygon
                    points="180,104 278,140 202,182 88,144"
                    fill="var(--gp-surface)"
                    fillOpacity="0.6"
                    stroke={
                      isLayerHighlighted(4)
                        ? "var(--gp-accent-strong)"
                        : "var(--gp-line-control)"
                    }
                    strokeWidth={isLayerHighlighted(4) ? "1.8" : "1.1"}
                    strokeDasharray="5 3"
                  />
                  <path
                    d="M 110 132 L 180 154 L 260 132"
                    fill="none"
                    stroke="var(--gp-accent)"
                    strokeWidth="1.4"
                    strokeDasharray="4 3"
                    className="gp-xray-flow"
                  />
                </g>

                {/* Layer 5: Trg (ETN) in legalizacija */}
                <g
                  className="gp-xray-layer"
                  onClick={() => {
                    setFocusedLayerId((prev) => (prev === 5 ? null : 5))
                  }}
                  style={{
                    opacity: getLayerOpacity(5),
                    transform: `translateY(${String(getLayerShiftY(5))}px)`,
                    transition:
                      "transform 340ms cubic-bezier(0.22, 1, 0.36, 1), opacity 240ms ease",
                    cursor: "pointer",
                  }}
                >
                  <polygon
                    points="180,104 278,140 202,182 88,144"
                    fill="var(--gp-surface)"
                    fillOpacity="0.72"
                    stroke={
                      isLayerHighlighted(5)
                        ? "var(--gp-accent-strong)"
                        : "var(--gp-line-control)"
                    }
                    strokeWidth={isLayerHighlighted(5) ? "1.9" : "1.2"}
                  />
                  {/* Extruded wireframe reference volume */}
                  <polygon
                    points="154,142 192,156 192,126 154,112"
                    fill="var(--gp-accent)"
                    fillOpacity="0.16"
                    stroke="var(--gp-accent)"
                    strokeWidth="1.4"
                  />
                  <polygon
                    points="192,156 226,138 226,108 192,126"
                    fill="var(--gp-accent)"
                    fillOpacity="0.1"
                    stroke="var(--gp-accent)"
                    strokeWidth="1.4"
                  />
                  <polygon
                    points="188,94 226,108 192,126 154,112"
                    fill="var(--gp-surface)"
                    fillOpacity="0.92"
                    stroke="var(--gp-accent-strong)"
                    strokeWidth="1.5"
                  />
                  <g transform="translate(190, 110)">
                    <circle
                      cx="0"
                      cy="0"
                      r="7"
                      fill="none"
                      stroke="var(--gp-accent)"
                      strokeWidth="1.2"
                      className="gp-xray-pulse"
                    />
                    <circle
                      cx="0"
                      cy="0"
                      r="2.4"
                      fill="var(--gp-accent-strong)"
                    />
                  </g>
                </g>
              </svg>
            </div>

            <p className="mt-2.5 text-center font-mono text-[11px] text-[var(--gp-ink-muted)]">
              {activeLayerMeta ? (
                <span className="inline-flex flex-wrap items-center justify-center gap-1.5">
                  <span>Izbran sloj: {activeLayerMeta.title}</span>
                  <span className="rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface)] px-2 py-0.5 text-[10px] font-medium text-[var(--gp-ink-muted)]">
                    ročni izbor
                  </span>
                </span>
              ) : (
                `Poudarjeni sloji za namen »${activeIntent.label}«: ${[
                  ...activeIntent.highlightedLayers,
                ]
                  .sort((a, b) => b - a)
                  .map(
                    (id) =>
                      XRAY_LAYERS.find((l) => l.id === id)?.title ?? String(id)
                  )
                  .join(" · ")}`
              )}
            </p>
          </div>

          {/* Right: 5 Interactive Layer Cards (ordered top-to-bottom to match isometric stack) */}
          <div className="min-w-0 space-y-2.5 lg:col-span-6">
            {[...XRAY_LAYERS].reverse().map((layer) => {
              const highlighted = isLayerHighlighted(layer.id)
              const focused = focusedLayerId === layer.id

              return (
                <button
                  key={layer.id}
                  type="button"
                  onClick={() => {
                    setFocusedLayerId((prev) =>
                      prev === layer.id ? null : layer.id
                    )
                  }}
                  aria-pressed={focused}
                  className={`min-h-[44px] w-full rounded-xl border p-3.5 text-left transition duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--gp-accent)] focus-visible:ring-offset-2 focus-visible:outline-none ${
                    highlighted
                      ? focused
                        ? "border-l-2 border-[var(--gp-accent)] border-l-[var(--gp-accent)] bg-[var(--gp-accent-soft)]/65 ring-1 ring-[var(--gp-accent)]/35"
                        : "border-l-2 border-[var(--gp-accent)] border-l-[var(--gp-accent)] bg-[var(--gp-accent-soft)]/50"
                      : "border-[var(--gp-line)] bg-[var(--gp-bg)] opacity-75 hover:opacity-100"
                  }`}
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-[var(--gp-ink)]">
                        <span>{layer.title}</span>
                        {focused ? (
                          <span className="rounded-full border border-[var(--gp-accent)]/40 bg-[var(--gp-surface)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--gp-accent)]">
                            ročni izbor
                          </span>
                        ) : null}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-[var(--gp-ink-muted)]">
                        {layer.summary}
                      </p>
                      {layer.supportingNote ? (
                        <p className="mt-1.5 text-[11px] font-medium text-[var(--gp-ink-muted)]">
                          {layer.supportingNote}
                        </p>
                      ) : null}
                    </div>
                    <span className="w-fit shrink-0 rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--gp-ink-muted)]">
                      {layer.source}
                    </span>
                  </div>
                </button>
              )
            })}
          </div>
        </div>

        {/* Intent Takeaway + CTA */}
        <motion.div
          key={activeIntent.id}
          initial={{ opacity: 0.7, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22 }}
          className="flex flex-col justify-between gap-4 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-5 sm:flex-row sm:items-center sm:p-6"
        >
          <div className="max-w-2xl space-y-1">
            <p className="font-mono text-[11px] font-semibold tracking-wide text-[var(--gp-accent)] uppercase">
              {activeIntent.label}
            </p>
            <p className="text-sm leading-relaxed font-medium text-[var(--gp-ink)] sm:text-base">
              {activeIntent.takeaway}
            </p>
          </div>
          <Link
            href={activeIntent.ctaHref}
            onClick={() => {
              trackUmamiEvent("kako_deluje_sample_click", {
                intent: activeIntent.id,
                route_bucket: activeIntent.ctaHref.startsWith("/analiza")
                  ? "analiza"
                  : activeIntent.ctaHref.startsWith("/legalizacija")
                    ? "legalizacija"
                    : activeIntent.ctaHref.startsWith("/cenik")
                      ? "cenik"
                      : "map",
              })
            }}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--gp-accent)] px-5 py-2.5 text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent-strong)]"
          >
            <span>{activeIntent.ctaLabel.replace(" →", "")}</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </motion.div>
      </div>
    </MotionConfig>
  )
}
