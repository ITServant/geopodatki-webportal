"use client"

import { useState } from "react"

type LayerId = 1 | 2 | 3

const LAYER_META: readonly {
  id: LayerId
  code: string
  label: string
  caption: string
}[] = [
  {
    id: 1,
    code: "01",
    label: "Kataster",
    caption: "494 m² · urejena meja",
  },
  {
    id: 2,
    code: "02",
    label: "Raba in infrastruktura",
    caption: "SS · 4 komunalni vodi",
  },
  {
    id: 3,
    code: "03",
    label: "Zazidljivost",
    caption: "FZ 40 % · Poročilo + DXF",
  },
]

const GRID_TICKS: readonly [number, number][] = [
  [64, 152],
  [120, 128],
  [180, 104],
  [180, 168],
  [240, 128],
  [296, 152],
]

export function LivingParcelStack() {
  const [activeLayer, setActiveLayer] = useState<LayerId | null>(null)
  const [svgHovered, setSvgHovered] = useState(false)

  const exploded = activeLayer !== null || svgHovered
  const activeMeta =
    LAYER_META.find((l) => l.id === activeLayer) ?? LAYER_META[2]!

  const getLayerOpacity = (id: LayerId): number => {
    if (activeLayer === null) return 1

    return activeLayer === id ? 1 : 0.35
  }

  const getLayerShiftY = (id: LayerId): number => {
    if (!exploded) return 0
    if (id === 1) return 14
    if (id === 2) return 0

    return -16
  }

  return (
    <div
      className="space-y-2.5 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3"
      onMouseLeave={() => {
        setActiveLayer(null)
        setSvgHovered(false)
      }}
    >
      <style>{`
        @keyframes gp-draw-parcel {
          0% { stroke-dashoffset: 380; opacity: 0.25; }
          100% { stroke-dashoffset: 0; opacity: 1; }
        }
        @keyframes gp-node-snap {
          0%, 35% { opacity: 0; transform: scale(0.4); }
          100% { opacity: 1; transform: scale(1); }
        }
        @keyframes gp-sheet-rise {
          0%, 25% { opacity: 0; transform: translateY(14px); }
          100% { opacity: 1; transform: translateY(0); }
        }
        @keyframes gp-utility-flow {
          0% { stroke-dashoffset: 160; opacity: 0; }
          40% { opacity: 0.9; }
          100% { stroke-dashoffset: 0; opacity: 0.9; }
        }
        @keyframes gp-volume-extrude {
          0%, 50% { opacity: 0; transform: translateY(12px) scaleY(0.7); }
          100% { opacity: 1; transform: translateY(0) scaleY(1); }
        }
        @keyframes gp-datum-pulse {
          0%, 100% { opacity: 0.85; transform: scale(1); }
          50% { opacity: 0.35; transform: scale(1.22); }
        }
        .gp-anim-parcel {
          stroke-dasharray: 380;
          animation: gp-draw-parcel 0.9s cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        .gp-anim-node {
          transform-box: fill-box;
          transform-origin: center;
          animation: gp-node-snap 0.9s ease-out forwards;
        }
        .gp-anim-sheet {
          animation: gp-sheet-rise 1.6s cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        .gp-anim-utility {
          stroke-dasharray: 160;
          animation: gp-utility-flow 1.6s ease-out forwards;
        }
        .gp-anim-volume {
          transform-box: fill-box;
          transform-origin: bottom center;
          animation: gp-volume-extrude 2.4s cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        .gp-anim-datum {
          transform-box: fill-box;
          transform-origin: center;
          animation: gp-datum-pulse 2.8s ease-in-out infinite;
        }
        @media (prefers-reduced-motion: reduce) {
          .gp-anim-parcel,
          .gp-anim-node,
          .gp-anim-sheet,
          .gp-anim-utility,
          .gp-anim-volume,
          .gp-anim-datum {
            animation: none !important;
            stroke-dashoffset: 0 !important;
            opacity: 1 !important;
            transform: none !important;
          }
        }
      `}</style>

      {/* Fixed-height SVG wrapper guarantees CLS = 0 */}
      <div
        className="h-[178px] w-full overflow-hidden rounded-lg bg-[var(--gp-surface)]"
        onMouseEnter={() => {
          setSvgHovered(true)
        }}
      >
        <svg
          viewBox="0 0 360 205"
          role="img"
          aria-label="Interaktivni izometrični prerez parcele: kataster, pravila in zazidljivost"
          className="h-full w-full"
        >
          <defs>
            <pattern
              id="gp-arch-hatch"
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
          <g stroke="var(--gp-line-control)" strokeWidth="1" opacity="0.65">
            {GRID_TICKS.map(([tx, ty]) => (
              <g key={`${String(tx)}-${String(ty)}`}>
                <line x1={tx - 3} y1={ty} x2={tx + 3} y2={ty} />
                <line x1={tx} y1={ty - 3} x2={tx} y2={ty + 3} />
              </g>
            ))}
          </g>

          {/* Layer 1: Kataster */}
          <g
            style={{
              opacity: getLayerOpacity(1),
              transform: `translateY(${String(getLayerShiftY(1))}px)`,
              transition: "transform 280ms ease, opacity 220ms ease",
            }}
          >
            {/* Base parcel plane */}
            <polygon
              points="180,104 282,142 204,186 84,146"
              fill="var(--gp-surface-muted)"
              fillOpacity="0.85"
              stroke={
                activeLayer === 1 ? "var(--gp-accent)" : "var(--gp-status-ok)"
              }
              strokeWidth="2"
              className="gp-anim-parcel"
            />
            {/* Urejena meja corner nodes */}
            {[
              [180, 104],
              [282, 142],
              [204, 186],
              [84, 146],
            ].map(([cx, cy]) => (
              <circle
                key={`node-${String(cx)}-${String(cy)}`}
                cx={cx}
                cy={cy}
                r="3.2"
                fill="var(--gp-status-ok)"
                stroke="var(--gp-surface)"
                strokeWidth="1.2"
                className="gp-anim-node"
              />
            ))}
          </g>

          {/* Layer 2: Pravila in vodi */}
          <g
            style={{
              opacity: getLayerOpacity(2),
              transform: `translateY(${String(getLayerShiftY(2))}px)`,
              transition: "transform 280ms ease, opacity 220ms ease",
            }}
          >
            <g className="gp-anim-sheet">
              <polygon
                points="180,78 278,115 202,158 88,120"
                fill="url(#gp-arch-hatch)"
                stroke={
                  activeLayer === 2
                    ? "var(--gp-accent)"
                    : "var(--gp-line-control)"
                }
                strokeWidth="1.4"
              />
              {/* Animated utility lines along parcel edge */}
              <path
                d="M 76 128 L 180 86 L 288 126"
                fill="none"
                stroke="var(--gp-accent)"
                strokeWidth="1.6"
                strokeDasharray="5 3"
                className="gp-anim-utility"
              />
              <path
                d="M 96 140 L 198 174 L 274 134"
                fill="none"
                stroke="var(--gp-status-ok)"
                strokeWidth="1.3"
                strokeDasharray="4 3"
                className="gp-anim-utility"
              />
            </g>
          </g>

          {/* Layer 3: Zazidljivost */}
          <g
            style={{
              opacity: getLayerOpacity(3),
              transform: `translateY(${String(getLayerShiftY(3))}px)`,
              transition: "transform 280ms ease, opacity 220ms ease",
            }}
          >
            <g className="gp-anim-volume">
              {/* Inscribed buildable footprint inside setbacks */}
              <polygon
                points="180,68 232,88 186,112 134,92"
                fill="var(--gp-accent)"
                fillOpacity="0.14"
                stroke="var(--gp-accent)"
                strokeWidth="1.3"
                strokeDasharray="3 2"
              />
              {/* Extruded architectural wireframe volume */}
              {/* Left wall */}
              <polygon
                points="134,92 186,112 186,74 134,54"
                fill="var(--gp-accent)"
                fillOpacity="0.18"
                stroke="var(--gp-accent)"
                strokeWidth="1.6"
              />
              {/* Right wall */}
              <polygon
                points="186,112 232,88 232,50 186,74"
                fill="var(--gp-accent)"
                fillOpacity="0.1"
                stroke="var(--gp-accent)"
                strokeWidth="1.6"
              />
              {/* Roof plane */}
              <polygon
                points="180,30 232,50 186,74 134,54"
                fill="var(--gp-surface)"
                fillOpacity="0.92"
                stroke="var(--gp-accent-strong)"
                strokeWidth="1.8"
              />
              {/* Datum calibration pulse ◎ */}
              <g transform="translate(183, 52)">
                <circle
                  cx="0"
                  cy="0"
                  r="8"
                  fill="none"
                  stroke="var(--gp-accent)"
                  strokeWidth="1.3"
                  className="gp-anim-datum"
                />
                <circle cx="0" cy="0" r="2.6" fill="var(--gp-accent-strong)" />
              </g>
            </g>
          </g>
        </svg>
      </div>

      {/* 3 Interactive Layer Selector Pills */}
      <div
        role="group"
        aria-label="Plasti prikaza parcele"
        className="grid grid-cols-3 gap-1.5"
      >
        {LAYER_META.map((layer) => {
          const isActive = activeLayer === layer.id

          return (
            <button
              key={layer.id}
              type="button"
              onMouseEnter={() => {
                setActiveLayer(layer.id)
              }}
              onFocus={() => {
                setActiveLayer(layer.id)
              }}
              onClick={() => {
                setActiveLayer((prev) => (prev === layer.id ? null : layer.id))
              }}
              className={`rounded-lg border px-2 py-1.5 text-left transition ${
                isActive
                  ? "border-[var(--gp-accent)] bg-[var(--gp-surface)] text-[var(--gp-ink)]"
                  : "border-[var(--gp-line)] bg-[var(--gp-surface-muted)] text-[var(--gp-ink-muted)] hover:border-[var(--gp-accent)] hover:text-[var(--gp-ink)]"
              }`}
            >
              <span className="block font-mono text-[10px] font-semibold text-[var(--gp-accent)]">
                {layer.code}
              </span>
              <span className="block truncate text-[11px] font-semibold">
                {layer.label}
              </span>
            </button>
          )
        })}
      </div>

      <p className="gp-num truncate text-center font-mono text-[11px] text-[var(--gp-ink-muted)]">
        {activeMeta.label}: {activeMeta.caption}
      </p>
    </div>
  )
}
