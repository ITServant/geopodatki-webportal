"use client"

import { useState } from "react"

export interface RentalPluginValues {
  coiVerified: boolean
  coiExpiresAt?: string
  scannedBarcode?: string
  turnaroundBufferHours: number
}

interface RentalPluginSlotProps {
  initialValues?: Partial<RentalPluginValues>
  onChange?: (values: RentalPluginValues) => void
}

export function RentalPluginSlot({
  initialValues,
  onChange,
}: RentalPluginSlotProps) {
  const [coiVerified, setCoiVerified] = useState(
    initialValues?.coiVerified ?? true
  )
  const [coiExpiresAt, setCoiExpiresAt] = useState(
    initialValues?.coiExpiresAt ?? "2026-12-31"
  )
  const [scannedBarcode, setScannedBarcode] = useState(
    initialValues?.scannedBarcode ?? ""
  )
  const [turnaroundBufferHours, setTurnaroundBufferHours] = useState(
    initialValues?.turnaroundBufferHours ?? 4
  )

  const notifyChange = (updated: Partial<RentalPluginValues>) => {
    onChange?.({
      coiVerified: updated.coiVerified ?? coiVerified,
      coiExpiresAt: updated.coiExpiresAt ?? coiExpiresAt,
      scannedBarcode: updated.scannedBarcode ?? scannedBarcode,
      turnaroundBufferHours:
        updated.turnaroundBufferHours ?? turnaroundBufferHours,
    })
  }

  return (
    <div
      data-slot="rental-plugin-slot"
      className="border-border-default bg-surface-sunken space-y-4 rounded-xl border p-4"
    >
      <h3 className="font-display text-sm font-semibold tracking-wide uppercase">
        Produkcijski parametri (Rental)
      </h3>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {/* COI Verification */}
        <div className="border-border-default bg-surface-raised rounded-lg border p-3">
          <div className="flex items-center justify-between">
            <span className="text-text-primary text-sm font-medium">
              Zavarovalna polica (COI)
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                coiVerified
                  ? "bg-emerald-500/10 text-emerald-500"
                  : "bg-status-danger/10 text-status-danger"
              }`}
            >
              {coiVerified ? "Preverjeno" : "Manjka / poteklo"}
            </span>
          </div>
          <div className="mt-2 flex items-center gap-2">
            <input
              type="checkbox"
              id="coi-toggle"
              checked={coiVerified}
              onChange={(e) => {
                setCoiVerified(e.target.checked)
                notifyChange({ coiVerified: e.target.checked })
              }}
              className="text-brand-primary rounded"
            />
            <label htmlFor="coi-toggle" className="text-text-secondary text-xs">
              COI veljaven do:
            </label>
            <input
              type="date"
              value={coiExpiresAt}
              onChange={(e) => {
                setCoiExpiresAt(e.target.value)
                notifyChange({ coiExpiresAt: e.target.value })
              }}
              className="border-border-default bg-surface-page text-text-primary rounded border px-2 py-0.5 text-xs"
            />
          </div>
        </div>

        {/* Turnaround Buffer */}
        <div className="border-border-default bg-surface-raised rounded-lg border p-3">
          <label
            htmlFor="turnaround-hours-select"
            className="text-text-primary block text-sm font-medium"
          >
            Pregledni / servisni interval
          </label>
          <p className="text-text-muted mt-0.5 text-xs">
            Čas po zaključku za tehnični pregled in servis.
          </p>
          <select
            id="turnaround-hours-select"
            value={turnaroundBufferHours}
            onChange={(e) => {
              const h = Math.floor(Number(e.target.value))
              setTurnaroundBufferHours(h)
              notifyChange({ turnaroundBufferHours: h })
            }}
            className="border-border-default bg-surface-page text-text-primary focus-visible:outline-text-primary mt-2 w-full rounded border px-2 py-1 text-xs"
          >
            <option value={4}>4 ure (standardni pregled opreme)</option>
            <option value={8}>8 ur (enodnevni servis)</option>
            <option value={24}>24 ur (detajlni remont vozila)</option>
          </select>
        </div>
      </div>

      {/* Barcode scanner */}
      <div className="border-border-default bg-surface-raised rounded-lg border p-3">
        <label
          htmlFor="barcode-input"
          className="text-text-primary block text-xs font-semibold uppercase"
        >
          Čitalnik črtne kode (prevzem / vračilo enote)
        </label>
        <div className="mt-1.5 flex gap-2">
          <input
            id="barcode-input"
            type="text"
            value={scannedBarcode}
            onChange={(e) => {
              setScannedBarcode(e.target.value)
              notifyChange({ scannedBarcode: e.target.value })
            }}
            placeholder="Skenirajte kodo (npr. BC-CAYENNE-01, BC-RONIN-02)..."
            className="border-border-default bg-surface-page text-text-primary focus-visible:outline-text-primary flex-1 rounded border px-3 py-1.5 font-mono text-xs"
          />
          <button
            type="button"
            onClick={() => {
              setScannedBarcode("BC-CAYENNE-01")
              notifyChange({ scannedBarcode: "BC-CAYENNE-01" })
            }}
            className="border-border-default bg-surface-sunken hover:border-text-primary text-text-primary rounded border px-3 py-1.5 text-xs font-medium"
          >
            Simuliraj sken
          </button>
        </div>
      </div>
    </div>
  )
}
