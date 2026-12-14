"use client"

import type { ParcelSummaryV1 } from "@itservant/mod-cadastre"
import { CheckCircle2, Layers, Lock, MapPin, ShieldAlert } from "lucide-react"
import { useState } from "react"

import { formatAreaM2, formatDateSI, formatDecimalSI } from "@/lib/format-si"

const NRP_TONE_VAR: Record<
  ParcelSummaryV1["nrpSplit"][number]["tone"],
  string
> = {
  residential: "var(--gp-status-ok)",
  agri: "var(--gp-status-warn)",
  forest: "var(--gp-ink-muted)",
  road: "var(--gp-line-control)",
}

export function ParcelPreviewCard({ parcels }: { parcels: ParcelSummaryV1[] }) {
  const [selectedEid, setSelectedEid] = useState<string>(
    parcels[1]?.eid ?? parcels[0]?.eid ?? ""
  )
  const [showObris, setShowObris] = useState<boolean>(true)

  const parcel = parcels.find((item) => item.eid === selectedEid) ?? parcels[0]

  if (!parcel) {
    return null
  }

  const isRegulated = parcel.boundaryStatus === "UREJENA"

  return (
    <div className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gp-line)] pb-4">
        <div className="flex items-center gap-2 text-xs text-[var(--gp-ink-muted)]">
          <MapPin
            className="h-4 w-4 shrink-0 text-[var(--gp-accent)]"
            aria-hidden="true"
          />
          <span className="gp-num font-mono font-medium whitespace-nowrap text-[var(--gp-ink)]">
            k.o. {parcel.koId} {parcel.koName} · {parcel.parcelNumber}
          </span>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-1">
          {parcels.map((item) => (
            <button
              key={item.eid}
              type="button"
              onClick={() => setSelectedEid(item.eid)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                item.eid === parcel.eid
                  ? "bg-[var(--gp-accent)] text-[var(--gp-accent-contrast)]"
                  : "text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
              }`}
            >
              {item.municipality}
            </button>
          ))}
        </div>
      </div>

      {/* 1. Urejenost meje badge */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-[var(--gp-ink)]">
            Urejenost meje (GURS KN)
          </p>
          <p className="gp-num mt-0.5 font-mono text-sm text-[var(--gp-ink-muted)]">
            Površina: {formatAreaM2(parcel.areaOfficialM2)} · EPSG:3794
          </p>
        </div>
        <span
          className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium text-[var(--gp-status-contrast)]"
          style={{
            backgroundColor: isRegulated
              ? "var(--gp-status-ok)"
              : "var(--gp-status-warn)",
          }}
        >
          {isRegulated ? (
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {isRegulated ? "Meja urejena" : "Meja neurejena"}
        </span>
      </div>

      {/* 2. STAVBE vs. STAVBE_OBRIS architectural/orthophoto vector diagram */}
      <div className="mt-4 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-3.5">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--gp-ink)]">
            <Layers
              className="h-3.5 w-3.5 text-[var(--gp-accent)]"
              aria-hidden="true"
            />
            <span>Stavbe in obris stavbe na DOF025</span>
          </div>
          <button
            type="button"
            onClick={() => setShowObris((prev) => !prev)}
            className="rounded border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)]"
          >
            {showObris ? "Skrijte obris" : "Prikažite obris"}
          </button>
        </div>

        <div className="overflow-hidden rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)]">
          <svg
            viewBox="0 0 360 132"
            className="block h-36 w-full"
            aria-label="Vektorski prikaz parcele, stavbe in obrisa na ortofotu"
          >
            <defs>
              <pattern
                id="gp-ortho-grid"
                width="24"
                height="24"
                patternUnits="userSpaceOnUse"
              >
                <path
                  d="M 24 0 L 0 0 0 24"
                  fill="none"
                  stroke="var(--gp-map-grid)"
                  strokeWidth="0.75"
                />
              </pattern>
            </defs>

            {/* Terrain / orthophoto coordinate grid */}
            <rect width="360" height="132" fill="url(#gp-ortho-grid)" />

            {/* Technical scale label */}
            <text
              x="348"
              y="16"
              textAnchor="end"
              fill="var(--gp-ink-muted)"
              fontSize="8.5"
              fontFamily="var(--font-mono)"
            >
              EPSG:3794 · 1:500
            </text>

            {/* Neighboring cadastral parcel boundaries */}
            <path
              d="M 0 28 L 62 22 L 54 114 L 0 118 M 360 20 L 298 26 L 286 112 L 360 116 M 62 22 L 58 0 M 298 26 L 304 0"
              fill="none"
              stroke="var(--gp-map-parcel-stroke)"
              strokeWidth="1"
              opacity="0.45"
            />

            {/* Target parcel polygon */}
            <polygon
              points="62,22 298,26 286,112 54,114"
              fill="var(--gp-map-parcel-fill)"
              stroke="var(--gp-accent)"
              strokeWidth="2"
              strokeDasharray={isRegulated ? undefined : "6 4"}
            />

            {/* Registered STAVBA footprint */}
            <rect
              x="112"
              y="44"
              width="94"
              height="48"
              fill="var(--gp-map-building-fill)"
              stroke="var(--gp-map-parcel-stroke)"
              strokeWidth="1.5"
            />
            <text
              x="159"
              y="72"
              textAnchor="middle"
              fill="var(--gp-ink)"
              fontSize="9"
              fontFamily="var(--font-mono)"
              fontWeight="500"
            >
              STAVBA
            </text>

            {/* Dashed roof outline (STAVBE_OBRIS) */}
            {showObris ? (
              parcel.hasUnregisteredExtension ? (
                <g>
                  <rect
                    x="206"
                    y="52"
                    width="38"
                    height="36"
                    fill="var(--gp-accent)"
                    fillOpacity="0.14"
                    stroke="var(--gp-accent)"
                    strokeWidth="1.75"
                    strokeDasharray="4 3"
                  />
                  <text
                    x="225"
                    y="73"
                    textAnchor="middle"
                    fill="var(--gp-accent-strong)"
                    fontSize="7.5"
                    fontFamily="var(--font-mono)"
                    fontWeight="600"
                  >
                    OBRIS
                  </text>
                </g>
              ) : (
                <g>
                  <rect
                    x="110"
                    y="42"
                    width="98"
                    height="52"
                    fill="var(--gp-accent)"
                    fillOpacity="0.14"
                    stroke="var(--gp-accent)"
                    strokeWidth="1.75"
                    strokeDasharray="4 3"
                  />
                  <text
                    x="159"
                    y="38"
                    textAnchor="middle"
                    fill="var(--gp-accent-strong)"
                    fontSize="7.5"
                    fontFamily="var(--font-mono)"
                    fontWeight="600"
                  >
                    OBRIS
                  </text>
                </g>
              )
            ) : null}
          </svg>

          {/* Status strip cleanly aligned inside the card */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--gp-line)] bg-[var(--gp-surface)] px-3 py-2 text-[11px]">
            <span className="gp-num font-mono text-[var(--gp-ink-muted)]">
              DOF025 ({parcel.dofEpoch}) · {formatDateSI(parcel.snapshotDate)}
            </span>
            {parcel.hasUnregisteredExtension && parcel.extensionDeltaPct ? (
              <span className="gp-num inline-flex items-center gap-1 rounded bg-[var(--gp-status-warn)] px-2 py-0.5 font-medium text-[var(--gp-status-contrast)]">
                <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                Odkrito odstopanje: +{parcel.extensionDeltaPct} %
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded bg-[var(--gp-status-ok)] px-2 py-0.5 font-medium text-[var(--gp-status-contrast)]">
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                Obris skladen s katastrom
              </span>
            )}
          </div>
        </div>
      </div>

      {/* 3. Namenska raba (NRP) split bar */}
      <div className="mt-4">
        <div className="mb-1.5 flex items-center justify-between text-xs">
          <span className="text-[var(--gp-ink-muted)]">
            Namenska raba prostora (NRP)
          </span>
          <span className="gp-num font-mono text-[var(--gp-ink)]">
            {parcel.nrpSplit
              .map(
                (s) =>
                  `${s.code} ${formatDecimalSI(s.pct, Number.isSafeInteger(s.pct) ? 0 : 1)} %`
              )
              .join(" · ")}
          </span>
        </div>
        <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[var(--gp-surface-muted)]">
          {parcel.nrpSplit.map((segment) => (
            <div
              key={segment.code}
              style={{
                width: `${segment.pct}%`,
                backgroundColor: NRP_TONE_VAR[segment.tone],
              }}
              title={`${segment.code}: ${segment.label} (${formatDecimalSI(segment.pct, Number.isSafeInteger(segment.pct) ? 0 : 1)} %)`}
            />
          ))}
        </div>
        <div className="mt-2 flex min-h-[3.25rem] flex-wrap content-start gap-x-3 gap-y-1.5 text-[11px] text-[var(--gp-ink-muted)]">
          {parcel.nrpSplit.map((segment) => (
            <span
              key={segment.code}
              className="inline-flex items-center gap-1.5"
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: NRP_TONE_VAR[segment.tone] }}
              />
              {segment.code} — {segment.label}
            </span>
          ))}
        </div>
      </div>

      {/* Locked paywall preview */}
      <div className="mt-5 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-3.5">
        <div className="space-y-2 text-xs">
          <div className="flex items-center justify-between text-[var(--gp-ink-muted)]">
            <span>GZ-1C časovni pogoj</span>
            <span className="rounded bg-[var(--gp-surface)] px-2 py-0.5 blur-[3px] select-none">
              150. čl. GZ-1 / 146.a čl. GZ-1C
            </span>
          </div>
          <div className="flex items-center justify-between text-[var(--gp-ink-muted)]">
            <span>Mnenjedajalci in varovalni pasovi</span>
            <span className="rounded bg-[var(--gp-surface)] px-2 py-0.5 blur-[3px] select-none">
              Občina, ARSO, DRSI
            </span>
          </div>
          <div className="flex items-center justify-between text-[var(--gp-ink-muted)]">
            <span>Komunalna infrastruktura (ZKGJI)</span>
            <span className="rounded bg-[var(--gp-surface)] px-2 py-0.5 blur-[3px] select-none">
              Vodovod, elektrika, kanalizacija
            </span>
          </div>
        </div>
        <div className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-4 py-2 text-xs font-medium text-[var(--gp-ink)]">
          <Lock
            className="h-3.5 w-3.5 text-[var(--gp-ink-muted)]"
            aria-hidden="true"
          />
          Zaklenjeno: DXF (EPSG:3794) in poročilo o nepremičnini ob zagonu
        </div>
      </div>
    </div>
  )
}
