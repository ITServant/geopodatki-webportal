"use client"

import type { ParcelSummaryV1 } from "@itservant/mod-cadastre"
import { CheckCircle2, Layers, Lock, MapPin, ShieldAlert } from "lucide-react"
import { useState } from "react"

import { formatAreaM2, formatDateSI } from "@/lib/format-si"

const NRP_TONE_VAR: Record<
  ParcelSummaryV1["nrpSplit"][number]["tone"],
  string
> = {
  residential: "var(--gp-status-ok)",
  agri: "var(--gp-status-warn)",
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
            className="h-4 w-4 text-[var(--gp-accent)]"
            aria-hidden="true"
          />
          <span className="gp-num font-mono font-medium text-[var(--gp-ink)]">
            k.o. {parcel.koId} {parcel.koName} · {parcel.parcelNumber}
          </span>
          <span>({parcel.municipality})</span>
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
          <p className="text-xs text-[var(--gp-ink-muted)]">
            Primer prikaza · Urejenost meje (GURS KN)
          </p>
          <p className="gp-num mt-0.5 font-mono text-sm text-[var(--gp-ink)]">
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

      {/* 2. STAVBE vs. STAVBE_OBRIS over DOF025 */}
      <div className="mt-4 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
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
            className="rounded border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)]"
          >
            {showObris ? "Skrij obris" : "Prikaži obris"}
          </button>
        </div>

        <div className="relative h-32 overflow-hidden rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)]">
          <svg
            viewBox="0 0 320 120"
            className="h-full w-full"
            aria-label="Shematski prikaz parcele, stavbe in obrisa na ortofotu"
          >
            {/* Target parcel highlighted with --gp-accent */}
            <polygon
              points="35,18 285,22 272,102 48,98"
              fill="var(--gp-map-parcel-fill)"
              stroke="var(--gp-accent)"
              strokeWidth="2"
              strokeDasharray={isRegulated ? undefined : "6 4"}
            />
            {/* Neutral grey STAVBE footprint */}
            <rect
              x="95"
              y="38"
              width="88"
              height="44"
              fill="var(--gp-map-building-fill)"
              stroke="var(--gp-map-parcel-stroke)"
              strokeWidth="1.5"
            />
            {/* STAVBE_OBRIS / potential extension */}
            {showObris && parcel.hasUnregisteredExtension ? (
              <rect
                x="183"
                y="46"
                width="34"
                height="32"
                fill="var(--gp-map-nrp-agri)"
                stroke="var(--gp-status-warn)"
                strokeWidth="1.75"
                strokeDasharray="4 3"
              />
            ) : null}
          </svg>
          <div className="absolute bottom-2 left-2 flex flex-wrap gap-2 text-[11px]">
            <span className="gp-num rounded border border-[var(--gp-line)] bg-[var(--gp-surface)] px-2 py-0.5 text-[var(--gp-ink)]">
              DOF025 ({parcel.dofEpoch}) · {formatDateSI(parcel.snapshotDate)}
            </span>
            {parcel.hasUnregisteredExtension && parcel.extensionDeltaPct ? (
              <span className="gp-num inline-flex items-center gap-1 rounded bg-[var(--gp-status-warn)] px-2 py-0.5 font-medium text-[var(--gp-status-contrast)]">
                <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                Odstopanje obrisa (+{parcel.extensionDeltaPct} %)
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
            {parcel.nrpSplit.map((s) => `${s.code} ${s.pct} %`).join(" · ")}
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
              title={`${segment.code}: ${segment.label} (${segment.pct} %)`}
            />
          ))}
        </div>
        <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-[var(--gp-ink-muted)]">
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
            <span>GZ-1C časovni pogoj (1. 1. 2005 / 1. 1. 2006)</span>
            <span className="rounded bg-[var(--gp-surface)] px-2 py-0.5 blur-[3px] select-none">
              Razred B · Preverba možna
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
        <a
          href="#cakalna-lista"
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--gp-accent)] px-4 py-2 text-xs font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent-strong)]"
        >
          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
          Odklenite DXF (EPSG:3794) in poročilo o nepremičnini ob zagonu
        </a>
      </div>
    </div>
  )
}
