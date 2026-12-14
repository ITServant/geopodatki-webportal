"use client"

import { useRouter } from "next/navigation"
import { useMemo, useState } from "react"

export interface SelectorBuildingUnit {
  eid: string
  koId: number
  stavbaId: number
  delStavbeId: number
  idZnak: string | null
  floor: number | null
  floorLabel: string
  partType: string
  areaNetM2: number | null
  areaUsableM2: number | null
  roomsCount: number | null
  roomBreakdown: string
  completeness: "complete" | "partial" | "none"
  hasLumpedAncillary: boolean
  uiChipSl: string | null
  canonicalPath: string
}

export interface BuildingUnitsPayload {
  building: {
    eid: string
    koId: number | null
    stavbaId: number | null
    yearBuilt: number | null
    floors: number
    hasElevator: boolean
    unitsCount: number
  }
  floors: string[]
  units: SelectorBuildingUnit[]
  ambiguityNoteSl: string
}

export function BuildingUnitSelectorModal({
  data,
  onClose,
}: {
  data: BuildingUnitsPayload
  onClose: () => void
}) {
  const router = useRouter()
  const [selectedFloor, setSelectedFloor] = useState<string>(
    data.floors[0] ?? ""
  )
  const [approxArea, setApproxArea] = useState<string>("")
  const [idZnakQuery, setIdZnakQuery] = useState<string>("")

  const filteredUnits = useMemo(() => {
    const idClean = idZnakQuery.trim().toLowerCase()
    const targetM2 = Number(approxArea.replace(",", "."))
    const hasAreaFilter =
      approxArea.trim().length > 0 && Number.isFinite(targetM2) && targetM2 > 0

    return data.units.filter((u) => {
      if (idClean) {
        return (
          (u.idZnak ?? "").toLowerCase().includes(idClean) ||
          u.eid.toLowerCase().includes(idClean)
        )
      }
      if (selectedFloor && u.floorLabel !== selectedFloor) {
        return false
      }
      if (hasAreaFilter && u.areaUsableM2 !== null) {
        return (
          Math.abs(u.areaUsableM2 - targetM2) <= Math.max(8, targetM2 * 0.25)
        )
      }

      return true
    })
  }, [data.units, selectedFloor, approxArea, idZnakQuery])

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Izbira dela stavbe"
    >
      <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[var(--gp-border)] bg-[var(--gp-paper-elevated)] p-5 text-[var(--gp-ink)] shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--gp-border)] pb-3">
          <div>
            <p className="text-xs font-semibold tracking-wider text-[var(--gp-accent-strong)] uppercase">
              Večstanovanjska stavba · {String(data.building.unitsCount)} delov
              stavbe
            </p>
            <h2 className="mt-0.5 text-lg font-bold">
              Izberite stanovanje ali del stavbe
            </h2>
            <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
              {data.ambiguityNoteSl}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[var(--gp-border)] px-2.5 py-1 text-xs font-medium hover:bg-black/5"
          >
            Zapri
          </button>
        </div>

        {/* Filter bar: approximate m² & direct ID znak */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="block text-xs">
            <span className="font-medium text-[var(--gp-ink-muted)]">
              Približna površina (m²)
            </span>
            <input
              type="text"
              inputMode="decimal"
              value={approxArea}
              onChange={(e) => setApproxArea(e.target.value)}
              placeholder="npr. 68"
              className="mt-1 w-full rounded-lg border border-[var(--gp-border)] bg-[var(--gp-paper)] px-3 py-1.5 text-sm"
            />
          </label>
          <label className="block text-xs">
            <span className="font-medium text-[var(--gp-ink-muted)]">
              Neposreden ID znak (izhod v sili)
            </span>
            <input
              type="text"
              value={idZnakQuery}
              onChange={(e) => setIdZnakQuery(e.target.value)}
              placeholder="npr. 1733-500-2"
              className="mt-1 w-full rounded-lg border border-[var(--gp-border)] bg-[var(--gp-paper)] px-3 py-1.5 text-sm"
            />
          </label>
        </div>

        {/* Step 1: Floor tabs */}
        {!idZnakQuery.trim() && (
          <div className="mt-4">
            <p className="text-xs font-semibold text-[var(--gp-ink-muted)]">
              1. korak — Etaža (nadstropje)
            </p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {data.floors.map((fl) => (
                <button
                  key={fl}
                  type="button"
                  onClick={() => setSelectedFloor(fl)}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                    selectedFloor === fl
                      ? "bg-[var(--gp-accent-strong)] text-white"
                      : "border border-[var(--gp-border)] bg-[var(--gp-paper)] hover:bg-black/5"
                  }`}
                >
                  {fl}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Step 2: Matching Units */}
        <div className="mt-4">
          <p className="text-xs font-semibold text-[var(--gp-ink-muted)]">
            2. korak — Izberite enoto ({String(filteredUnits.length)})
          </p>
          <div className="mt-2 space-y-2">
            {filteredUnits.length === 0 ? (
              <p className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-paper)] p-3 text-xs text-[var(--gp-ink-muted)]">
                Noben del stavbe ne ustreza izbranim filtrom.
              </p>
            ) : (
              filteredUnits.map((unit) => (
                <button
                  key={unit.eid}
                  type="button"
                  onClick={() => {
                    onClose()
                    router.push(unit.canonicalPath)
                  }}
                  className="flex w-full items-center justify-between gap-3 rounded-xl border border-[var(--gp-border)] bg-[var(--gp-paper)] p-3 text-left transition hover:border-[var(--gp-accent-strong)]"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold">
                        Del {String(unit.delStavbeId)} · {unit.floorLabel}
                      </span>
                      {unit.uiChipSl && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-900">
                          {unit.uiChipSl}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-[var(--gp-ink-muted)]">
                      {unit.roomBreakdown}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-bold">
                      {unit.areaUsableM2 !== null
                        ? `${unit.areaUsableM2.toFixed(1).replace(".", ",")} m²`
                        : "—"}
                    </p>
                    <p className="text-[11px] text-[var(--gp-ink-muted)]">
                      {unit.idZnak ?? unit.eid}
                    </p>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
