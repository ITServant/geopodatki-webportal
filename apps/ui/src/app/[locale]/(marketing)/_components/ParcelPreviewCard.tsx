"use client"

import { CheckCircle2, Layers, Lock, MapPin, ShieldAlert } from "lucide-react"
import { useState } from "react"

type SampleParcel = {
  id: string
  koLabel: string
  parcelNumber: string
  municipality: string
  boundaryStatus: "UREJENA" | "NEUREJENA"
  areaM2: number
  hasUnregisteredExtension: boolean
  nrpSplit: { code: string; label: string; pct: number; color: string }[]
}

const SAMPLE_PARCELS: SampleParcel[] = [
  {
    id: "ljubljana",
    koLabel: "k.o. 1736 Vič",
    parcelNumber: "412/3",
    municipality: "Ljubljana",
    boundaryStatus: "UREJENA",
    areaM2: 648,
    hasUnregisteredExtension: false,
    nrpSplit: [
      {
        code: "SSse",
        label: "Splošne stanovanjske površine",
        pct: 84,
        color: "bg-emerald-400",
      },
      {
        code: "CD",
        label: "Prometne površine",
        pct: 16,
        color: "bg-cyan-400",
      },
    ],
  },
  {
    id: "kocevje",
    koLabel: "k.o. 1581 Kočevje",
    parcelNumber: "891/2",
    municipality: "Kočevje",
    boundaryStatus: "NEUREJENA",
    areaM2: 1420,
    hasUnregisteredExtension: true,
    nrpSplit: [
      {
        code: "SK",
        label: "Površine podeželskega naselja",
        pct: 62,
        color: "bg-emerald-400",
      },
      {
        code: "K1",
        label: "Najboljša kmetijska zemljišča",
        pct: 38,
        color: "bg-amber-400",
      },
    ],
  },
]

export function ParcelPreviewCard() {
  const [selectedId, setSelectedId] = useState<string>("kocevje")
  const [showObris, setShowObris] = useState<boolean>(true)

  const parcel =
    SAMPLE_PARCELS.find((item) => item.id === selectedId) ?? SAMPLE_PARCELS[0]!

  const isRegulated = parcel.boundaryStatus === "UREJENA"

  return (
    <div className="rounded-2xl border border-slate-800/90 bg-slate-950/90 p-5 shadow-2xl shadow-cyan-950/20 backdrop-blur">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-4">
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <MapPin className="h-4 w-4 text-cyan-400" />
          <span className="font-mono text-slate-200">
            {parcel.koLabel} · {parcel.parcelNumber}
          </span>
          <span className="text-slate-500">({parcel.municipality})</span>
        </div>

        <div className="flex items-center gap-1.5 rounded-lg bg-slate-900 p-1">
          {SAMPLE_PARCELS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSelectedId(item.id)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                item.id === parcel.id
                  ? "bg-cyan-500/20 text-cyan-300"
                  : "text-slate-400 hover:text-slate-200"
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
          <p className="text-xs text-slate-400">Urejenost meje (GURS KN)</p>
          <p className="mt-0.5 font-mono text-sm text-slate-200">
            Površina: {parcel.areaM2} m² · EPSG:3794
          </p>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
            isRegulated
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
              : "border-amber-500/40 bg-amber-500/10 text-amber-300"
          }`}
        >
          {isRegulated ? (
            <CheckCircle2 className="h-3.5 w-3.5" />
          ) : (
            <ShieldAlert className="h-3.5 w-3.5" />
          )}
          {isRegulated ? "Meja urejena" : "Meja neurejena"}
        </span>
      </div>

      {/* 2. STAVBE vs. STAVBE_OBRIS over DOF025 */}
      <div className="mt-4 rounded-xl border border-slate-800 bg-slate-900/70 p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
            <Layers className="h-3.5 w-3.5 text-cyan-400" />
            <span>Stavbe in obris stavbe na DOF025</span>
          </div>
          <button
            type="button"
            onClick={() => setShowObris((prev) => !prev)}
            className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-[11px] text-slate-300 transition hover:border-cyan-500/50"
          >
            {showObris ? "Skrij obris" : "Prikaži obris"}
          </button>
        </div>

        <div className="relative h-32 overflow-hidden rounded-lg border border-slate-800 bg-[radial-gradient(#1e293b_1px,transparent_1px)] [background-size:14px_14px]">
          <svg
            viewBox="0 0 320 120"
            className="h-full w-full"
            aria-label="Shematski prikaz parcele, stavbe in obrisa na ortofotu"
          >
            {/* Parcel polygon */}
            <polygon
              points="35,18 285,22 272,102 48,98"
              fill="rgba(16, 185, 129, 0.08)"
              stroke={isRegulated ? "#34d399" : "#fbbf24"}
              strokeWidth="2"
              strokeDasharray={isRegulated ? undefined : "6 4"}
            />
            {/* Registered STAVBE footprint */}
            <rect
              x="95"
              y="38"
              width="88"
              height="44"
              fill="rgba(148, 163, 184, 0.25)"
              stroke="#cbd5e1"
              strokeWidth="1.5"
            />
            {/* STAVBE_OBRIS / potential extension */}
            {showObris && parcel.hasUnregisteredExtension ? (
              <rect
                x="183"
                y="46"
                width="34"
                height="32"
                fill="rgba(245, 158, 11, 0.22)"
                stroke="#f59e0b"
                strokeWidth="1.75"
                strokeDasharray="4 3"
              />
            ) : null}
          </svg>
          <div className="absolute bottom-2 left-2 flex flex-wrap gap-2 text-[11px]">
            <span className="rounded bg-slate-950/90 px-2 py-0.5 text-slate-300">
              DOF025 (2021–2023)
            </span>
            {parcel.hasUnregisteredExtension ? (
              <span className="rounded bg-amber-500/20 px-2 py-0.5 text-amber-300">
                Zaznano odstopanje obrisa (+28 %)
              </span>
            ) : (
              <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-emerald-300">
                Obris skladen s katastrom
              </span>
            )}
          </div>
        </div>
      </div>

      {/* 3. Namenska raba (NRP) split bar */}
      <div className="mt-4">
        <div className="mb-1.5 flex items-center justify-between text-xs">
          <span className="text-slate-400">Namenska raba prostora (NRP)</span>
          <span className="font-mono text-slate-300">
            {parcel.nrpSplit.map((s) => `${s.code} ${s.pct} %`).join(" · ")}
          </span>
        </div>
        <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
          {parcel.nrpSplit.map((segment) => (
            <div
              key={segment.code}
              style={{ width: `${segment.pct}%` }}
              className={segment.color}
              title={`${segment.code}: ${segment.label} (${segment.pct} %)`}
            />
          ))}
        </div>
        <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-slate-400">
          {parcel.nrpSplit.map((segment) => (
            <span key={segment.code} className="inline-flex items-center gap-1">
              <span className={`h-2 w-2 rounded-full ${segment.color}`} />
              {segment.code} — {segment.label}
            </span>
          ))}
        </div>
      </div>

      {/* Locked paywall preview */}
      <div className="mt-5 rounded-xl border border-slate-800 bg-slate-900/50 p-3.5">
        <div className="space-y-2 text-xs">
          <div className="flex items-center justify-between text-slate-400">
            <span>GZ-1C časovni pogoj (1. 1. 2005 / 1. 1. 2006)</span>
            <span className="rounded bg-slate-800 px-2 py-0.5 blur-[3px] select-none">
              Razred B · Preverba možna
            </span>
          </div>
          <div className="flex items-center justify-between text-slate-400">
            <span>Mnenjedajalci in varovalni pasovi</span>
            <span className="rounded bg-slate-800 px-2 py-0.5 blur-[3px] select-none">
              Občina, ARSO, DRSI
            </span>
          </div>
          <div className="flex items-center justify-between text-slate-400">
            <span>Komunalna infrastruktura (ZKGJI)</span>
            <span className="rounded bg-slate-800 px-2 py-0.5 blur-[3px] select-none">
              Vodovod, elektrika, kanalizacija
            </span>
          </div>
        </div>
        <a
          href="#cakalna-lista"
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-cyan-400"
        >
          <Lock className="h-3.5 w-3.5" />
          Odkleni DXF (EPSG:3794) in PDF poročilo o nepremičnini ob zagonu
        </a>
      </div>
    </div>
  )
}
