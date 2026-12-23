"use client"

import { PRIMER_PRIKAZA_PARCELS } from "@itservant/mod-cadastre"
import { formatParcelCountSI } from "@itservant/mod-ops"
import { EyeOff, GitCompare, Layers, Star, Trash2 } from "lucide-react"
import { useEffect, useState } from "react"

import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { formatAreaM2, formatEur } from "@/lib/format-si"
import { Link } from "@/lib/navigation"

interface WorkspaceParcel {
  eid: string
  koId: number
  koName: string
  parcelNumber: string
  municipality: string
  areaOfficialM2: number
  favourite: boolean
  rejected: boolean
  askingPriceEur: string
  listingUrl: string
  selectedForCompare: boolean
  selectedForMerge: boolean
}

interface SavedMergedGroup {
  ko: string
  parcels: string[]
  areaM2: number
  savedAt: string
}

const STORAGE_PARCELS_KEY = "gp_workspace_parcels_v1"
const STORAGE_HIDE_KEY = "gp_workspace_hide_rejected_v1"
const STORAGE_MERGED_GROUPS_KEY = "gp_workspace_merged_groups_v1"

export function MojeParceleClient() {
  const [items, setItems] = useState<WorkspaceParcel[]>([])
  const [hideRejectedOnMap, setHideRejectedOnMap] = useState(true)
  const [savedGroups, setSavedGroups] = useState<SavedMergedGroup[]>([])
  const [hydrated, setHydrated] = useState(false)

  useEffect(() => {
    const rafId = requestAnimationFrame(() => {
      try {
        const savedParcels = localStorage.getItem(STORAGE_PARCELS_KEY)
        if (savedParcels) {
          const parsed = JSON.parse(savedParcels) as WorkspaceParcel[]
          if (Array.isArray(parsed)) {
            setItems(parsed)
          }
        }
        const savedHide = localStorage.getItem(STORAGE_HIDE_KEY)
        if (savedHide !== null) {
          setHideRejectedOnMap(savedHide === "true")
        }
        const rawGroups = localStorage.getItem(STORAGE_MERGED_GROUPS_KEY)
        if (rawGroups) {
          const parsedGroups = JSON.parse(rawGroups) as SavedMergedGroup[]
          if (Array.isArray(parsedGroups)) {
            setSavedGroups(parsedGroups)
          }
        }
      } catch {
        // ignore storage errors
      } finally {
        setHydrated(true)
      }
      void (async () => {
        try {
          const res = await fetch("/api/account/saved-parcels")
          if (!res.ok) return
          const payload = (await res.json()) as {
            items?: {
              parcelEid: string
              koId: number
              koName: string | null
              parcelNumber: string
              municipality: string | null
              areaM2: number | null
            }[]
          }
          if (!Array.isArray(payload.items) || payload.items.length === 0) {
            return
          }
          setItems((prev) => {
            const map = new Map<string, WorkspaceParcel>()
            for (const p of prev) {
              map.set(`${String(p.koId)}:${p.parcelNumber}`, p)
            }
            for (const it of payload.items ?? []) {
              const key = `${String(it.koId)}:${it.parcelNumber}`
              if (!map.has(key)) {
                map.set(key, {
                  eid: it.parcelEid,
                  koId: it.koId,
                  koName: it.koName ?? "",
                  parcelNumber: it.parcelNumber,
                  municipality: it.municipality ?? "",
                  areaOfficialM2: it.areaM2 ?? 0,
                  favourite: true,
                  rejected: false,
                  askingPriceEur: "",
                  listingUrl: "",
                  selectedForCompare: false,
                  selectedForMerge: false,
                })
              }
            }

            return Array.from(map.values())
          })
        } catch {
          // ignore network errors for guest/offline users
        }
      })()
    })

    return () => {
      cancelAnimationFrame(rafId)
    }
  }, [])

  useEffect(() => {
    if (!hydrated) return
    try {
      localStorage.setItem(STORAGE_PARCELS_KEY, JSON.stringify(items))
      localStorage.setItem(STORAGE_HIDE_KEY, String(hideRejectedOnMap))
    } catch {
      // ignore storage errors
    }
  }, [items, hideRejectedOnMap, hydrated])

  const visibleItems = items.filter(
    (item) => !(hideRejectedOnMap && item.rejected)
  )
  const compared = items
    .filter((i) => !i.rejected && i.selectedForCompare)
    .slice(0, 5)
  const merged = items.filter((i) => !i.rejected && i.selectedForMerge)
  const mergedTotalArea = merged.reduce((sum, p) => sum + p.areaOfficialM2, 0)

  const loadSampleParcels = () => {
    setItems(
      PRIMER_PRIKAZA_PARCELS.map((p, idx) => ({
        eid: p.eid,
        koId: p.koId,
        koName: p.koName,
        parcelNumber: p.parcelNumber,
        municipality: p.municipality,
        areaOfficialM2: p.areaOfficialM2,
        favourite: idx === 0,
        rejected: false,
        askingPriceEur: idx === 0 ? "145000" : "",
        listingUrl: "",
        selectedForCompare: idx < 2,
        selectedForMerge: false,
      }))
    )
  }

  const toggleField = (
    eid: string,
    field: "favourite" | "rejected" | "selectedForCompare" | "selectedForMerge"
  ) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.eid !== eid) return item
        if (
          field === "selectedForCompare" &&
          !item.selectedForCompare &&
          prev.filter((p) => !p.rejected && p.selectedForCompare).length >= 5
        ) {
          return item
        }

        switch (field) {
          case "favourite":
            return { ...item, favourite: !item.favourite }
          case "rejected": {
            const nextRejected = !item.rejected

            return nextRejected
              ? {
                  ...item,
                  rejected: true,
                  favourite: false,
                  selectedForCompare: false,
                  selectedForMerge: false,
                }
              : {
                  ...item,
                  rejected: false,
                }
          }
          case "selectedForCompare":
            return { ...item, selectedForCompare: !item.selectedForCompare }
          case "selectedForMerge":
            return { ...item, selectedForMerge: !item.selectedForMerge }
        }
      })
    )
  }

  return (
    <div className="min-h-screen bg-[var(--gp-bg)] text-[var(--gp-ink)]">
      <MarcomHeader />
      <div className="mx-auto w-full max-w-[1440px] space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
          <div>
            <h1 className="text-[clamp(1.75rem,3.6vw,2.6rem)] font-extrabold">
              Moje parcele
            </h1>
            <p className="text-sm text-[var(--gp-ink-muted)]">
              Priljubljene parcele, primerjava do 5 parcel, opombe o ceni ter
              združitev v gradbeno parcelo.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setHideRejectedOnMap((prev) => !prev)
            }}
            className="inline-flex items-center gap-2 rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-4 py-2 text-xs font-semibold"
          >
            <EyeOff className="h-4 w-4" aria-hidden="true" />
            Skrijte zavrnjene na zemljevidu:{" "}
            {hideRejectedOnMap ? "Vključeno" : "Izključeno"}
          </button>
        </div>

        <section className="space-y-3">
          {visibleItems.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--gp-line)] bg-[var(--gp-surface)] p-8 text-center">
              <p className="text-sm font-semibold text-[var(--gp-ink)]">
                Nimate še shranjenih parcel
              </p>
              <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
                Odprite zemljevid, izberite parcelo in v levem panelu kliknite
                gumb „☆ Shrani parcelo“, da jo dodate v svoj izbor za primerjavo
                ali združitev v gradbeno parcelo.
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-3">
                <Link
                  href="/zemljevid"
                  className="inline-flex min-h-[38px] items-center rounded-full bg-[var(--gp-accent-strong)] px-4 py-2 text-xs font-semibold text-[var(--gp-accent-contrast)] hover:bg-[var(--gp-accent)]"
                >
                  Odpri zemljevid
                </Link>
                <button
                  type="button"
                  onClick={loadSampleParcels}
                  className="inline-flex min-h-[38px] items-center rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-4 py-2 text-xs font-semibold text-[var(--gp-ink)] hover:border-[var(--gp-accent)]"
                >
                  Naloži vzorčni primer
                </button>
              </div>
            </div>
          ) : (
            visibleItems.map((item) => (
              <div
                key={item.eid}
                className="grid gap-3 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-4 sm:grid-cols-[1fr_auto]"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/povzetek/${String(item.koId)}/${encodeURIComponent(item.parcelNumber.replaceAll("/", "-"))}`}
                      className="font-bold hover:text-[var(--gp-accent)]"
                    >
                      Parcela{" "}
                      <span className="gp-num">{item.parcelNumber}</span> · k.o.{" "}
                      {item.koName} ({item.koId})
                    </Link>
                    <span className="gp-num text-xs text-[var(--gp-ink-muted)]">
                      {formatAreaM2(item.areaOfficialM2)}
                    </span>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <input
                      type="number"
                      value={item.askingPriceEur}
                      onChange={(e) => {
                        const val = e.target.value
                        setItems((prev) =>
                          prev.map((p) =>
                            p.eid === item.eid
                              ? { ...p, askingPriceEur: val }
                              : p
                          )
                        )
                      }}
                      placeholder="Zahtevana cena (EUR)"
                      className="gp-num min-h-[38px] rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-xs"
                    />
                    <input
                      type="url"
                      value={item.listingUrl}
                      onChange={(e) => {
                        const val = e.target.value
                        setItems((prev) =>
                          prev.map((p) =>
                            p.eid === item.eid ? { ...p, listingUrl: val } : p
                          )
                        )
                      }}
                      placeholder="URL oglasa (npr. nepremicnine.net/...)"
                      className="min-h-[38px] rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-xs"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      toggleField(item.eid, "favourite")
                    }}
                    className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                      item.favourite
                        ? "bg-[var(--gp-accent)] text-[var(--gp-accent-contrast)]"
                        : "bg-[var(--gp-surface-muted)] text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
                    }`}
                  >
                    <Star className="h-3.5 w-3.5" aria-hidden="true" />
                    Priljubljena
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      toggleField(item.eid, "selectedForCompare")
                    }}
                    className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                      item.selectedForCompare
                        ? "bg-[var(--gp-ink)] text-[var(--gp-bg)]"
                        : "bg-[var(--gp-surface-muted)] text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
                    }`}
                  >
                    <GitCompare className="h-3.5 w-3.5" aria-hidden="true" />
                    Primerjajte ({compared.length}/5)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      toggleField(item.eid, "selectedForMerge")
                    }}
                    className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                      item.selectedForMerge
                        ? "bg-[var(--gp-accent-strong)] text-[var(--gp-accent-contrast)]"
                        : "bg-[var(--gp-surface-muted)] text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
                    }`}
                  >
                    <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                    Gradbena parcela
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const nextRejected = !item.rejected
                      toggleField(item.eid, "rejected")
                      if (nextRejected) {
                        const deleteRemote = async () => {
                          try {
                            await fetch("/api/account/saved-parcels", {
                              method: "DELETE",
                              headers: { "content-type": "application/json" },
                              body: JSON.stringify({
                                koId: item.koId,
                                parcelNumber: item.parcelNumber,
                              }),
                            })
                          } catch {
                            // ignore network errors for guest/offline users
                          }
                        }
                        deleteRemote()
                      }
                    }}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-[var(--gp-surface-muted)] px-3 py-1.5 text-xs font-semibold text-[var(--gp-ink-muted)] transition hover:text-[var(--gp-ink)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Zavrnite
                  </button>
                </div>
              </div>
            ))
          )}
        </section>

        {savedGroups.length > 0 ? (
          <section className="space-y-3">
            <h2 className="text-base font-bold">
              Shranjene gradbene parcele (združene skupine)
            </h2>
            {savedGroups.map((group) => {
              const primarySlug = encodeURIComponent(
                (group.parcels[0] ?? "").replaceAll("/", "-")
              )
              const slugList = encodeURIComponent(
                group.parcels.map((s) => s.replaceAll("/", "-")).join(",")
              )

              return (
                <div
                  key={`${group.ko}:${group.parcels.join(",")}`}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--gp-accent)] bg-[var(--gp-surface)] p-5"
                >
                  <div>
                    <p className="font-semibold text-[var(--gp-ink)]">
                      k.o. {group.ko} · Parcele: {group.parcels.join(" + ")}
                    </p>
                    <p className="gp-num mt-1 text-sm text-[var(--gp-ink-muted)]">
                      Skupna površina: {formatAreaM2(group.areaM2)}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 text-xs font-semibold">
                    <Link
                      href={`/povzetek/${group.ko}/${primarySlug}?parcels=${slugList}`}
                      className="rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3.5 py-2 hover:border-[var(--gp-accent)]"
                    >
                      Povzetek
                    </Link>
                    <Link
                      href={`/analiza/${group.ko}/${primarySlug}?parcels=${slugList}`}
                      className="rounded-full bg-[var(--gp-accent-strong)] px-3.5 py-2 text-[var(--gp-accent-contrast)] hover:bg-[var(--gp-accent)]"
                    >
                      Analiza in DXF
                    </Link>
                    <Link
                      href={`/?ko=${group.ko}&st=${primarySlug}&parcels=${slugList}`}
                      className="rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3.5 py-2 hover:border-[var(--gp-accent)]"
                    >
                      Odprite na zemljevidu
                    </Link>
                  </div>
                </div>
              )
            })}
          </section>
        ) : null}

        {merged.length >= 2 ? (
          <section className="rounded-2xl border border-[var(--gp-accent)] bg-[var(--gp-surface)] p-5">
            <h2 className="text-base font-bold">
              Združena gradbena parcela ({formatParcelCountSI(merged.length)})
            </h2>
            <p className="gp-num mt-1 text-sm text-[var(--gp-ink-muted)]">
              Skupna uradna površina: {formatAreaM2(mergedTotalArea)}
            </p>
            <div className="mt-3 flex flex-wrap gap-2 text-xs font-semibold">
              <Link
                href={`/povzetek/${String(merged[0]!.koId)}/${encodeURIComponent(merged[0]!.parcelNumber.replaceAll("/", "-"))}?parcels=${encodeURIComponent(merged.map((m) => m.parcelNumber.replaceAll("/", "-")).join(","))}`}
                className="rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3.5 py-2 hover:border-[var(--gp-accent)]"
              >
                Skupni povzetek
              </Link>
              <Link
                href={`/analiza/${String(merged[0]!.koId)}/${encodeURIComponent(merged[0]!.parcelNumber.replaceAll("/", "-"))}?parcels=${encodeURIComponent(merged.map((m) => m.parcelNumber.replaceAll("/", "-")).join(","))}`}
                className="rounded-full bg-[var(--gp-accent-strong)] px-3.5 py-2 text-[var(--gp-accent-contrast)] hover:bg-[var(--gp-accent)]"
              >
                Skupna analiza in DXF
              </Link>
              <Link
                href={`/?ko=${String(merged[0]!.koId)}&st=${encodeURIComponent(merged[0]!.parcelNumber.replaceAll("/", "-"))}&parcels=${encodeURIComponent(merged.map((m) => m.parcelNumber.replaceAll("/", "-")).join(","))}`}
                className="rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3.5 py-2 hover:border-[var(--gp-accent)]"
              >
                Odprite na zemljevidu
              </Link>
            </div>
          </section>
        ) : null}

        {compared.length > 0 ? (
          <section className="overflow-x-auto rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5">
            <h2 className="mb-3 text-base font-bold">
              Primerjava izbranih parcel ({compared.length}/5)
            </h2>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--gp-line)] text-[var(--gp-ink-muted)]">
                  <th className="py-2">Parcela</th>
                  <th className="py-2">Površina</th>
                  <th className="py-2">Zahtevana cena</th>
                </tr>
              </thead>
              <tbody>
                {compared.map((c) => (
                  <tr
                    key={c.eid}
                    className="border-b border-[var(--gp-line)] last:border-0"
                  >
                    <td className="py-2 font-semibold">
                      {c.parcelNumber} ({c.koName})
                    </td>
                    <td className="gp-num py-2">
                      {formatAreaM2(c.areaOfficialM2)}
                    </td>
                    <td className="gp-num py-2">
                      {c.askingPriceEur
                        ? formatEur(Number(c.askingPriceEur))
                        : "ni podatka"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ) : null}
      </div>
      <MarcomFooter />
    </div>
  )
}
