"use client"

import { NON_VAT_PRICE_LABEL } from "@itservant/mod-ops"
import {
  Check,
  Copy,
  CreditCard,
  Download,
  Key,
  Landmark,
  Layers,
  LogOut,
  Plus,
  Trash2,
  UserCheck,
  Users,
} from "lucide-react"
import { useEffect, useState } from "react"

import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { authClient, getSessionCSR } from "@/lib/auth-client"
import { formatAreaM2, formatEur } from "@/lib/format-si"
import { Link } from "@/lib/navigation"

interface PlanOption {
  sku: string
  nameSl: string
  monthlyEur: number
  annualMonthlyEur: number
}

interface WorkspaceOrder {
  orderId: string
  parcelEid: string | null
  paymentMethod: string
  paymentState: string
  createdAt: string
  koId?: number
  parcelNumber?: string
}

interface SavedParcel {
  eid: string
  koId: number
  koName: string
  parcelNumber: string
  municipality: string
  areaOfficialM2: number
}

interface SavedMergedGroup {
  ko: string
  parcels: string[]
  areaM2: number
  savedAt: string
}

interface ApiKeyItem {
  id: string
  label: string
  prefix: string
  createdAt: string
  requestCount: number
  revoked: boolean
}

const STORAGE_PARCELS_KEY = "gp_workspace_parcels_v1"
const STORAGE_MERGED_GROUPS_KEY = "gp_workspace_merged_groups_v1"

export function RacunClient({
  initialPlan,
  initialBilling,
  planOptions,
}: {
  readonly initialPlan: string | null
  readonly initialBilling: "monthly" | "annual"
  readonly planOptions: readonly PlanOption[]
}) {
  const [signedIn, setSignedIn] = useState(false)
  const [userEmail, setUserEmail] = useState<string | null>(null)
  const [loginEmail, setLoginEmail] = useState("")
  const [loginPassword, setLoginPassword] = useState("")
  const [authBusy, setAuthBusy] = useState(false)
  const [authMessage, setAuthMessage] = useState<string | null>(null)

  const [orders, setOrders] = useState<WorkspaceOrder[]>([])
  const [savedParcels] = useState<SavedParcel[]>(() => {
    if (typeof window === "undefined") return []
    try {
      const raw = localStorage.getItem(STORAGE_PARCELS_KEY)

      return raw ? (JSON.parse(raw) as SavedParcel[]) : []
    } catch {
      return []
    }
  })
  const [mergedGroups] = useState<SavedMergedGroup[]>(() => {
    if (typeof window === "undefined") return []
    try {
      const raw = localStorage.getItem(STORAGE_MERGED_GROUPS_KEY)

      return raw ? (JSON.parse(raw) as SavedMergedGroup[]) : []
    } catch {
      return []
    }
  })

  const [selectedPlanSku, setSelectedPlanSku] = useState<string>(
    initialPlan && planOptions.some((p) => p.sku === initialPlan)
      ? initialPlan
      : "b2b_pro_monthly"
  )
  const [billingCycle, setBillingCycle] = useState<"monthly" | "annual">(
    initialBilling
  )
  const [planBusy, setPlanBusy] = useState(false)
  const [planResult, setPlanResult] = useState<string | null>(null)

  const [teamSeats, setTeamSeats] = useState<string[]>([])
  const [newSeatEmail, setNewSeatEmail] = useState("")

  const [apiKeys, setApiKeys] = useState<ApiKeyItem[]>([])
  const [newKeyLabel, setNewKeyLabel] = useState("")
  const [createdRawKey, setCreatedRawKey] = useState<string | null>(null)
  const [copiedKey, setCopiedKey] = useState(false)

  const loadWorkspace = async () => {
    try {
      let sessionEmail: string | null = null
      try {
        const sessionRes = await getSessionCSR()
        sessionEmail = sessionRes.data?.user?.email ?? null
      } catch {
        sessionEmail = null
      }
      const [wsRes, keysRes] = await Promise.all([
        fetch("/api/account/workspace"),
        fetch("/api/account/api-keys"),
      ])
      if (wsRes.ok) {
        const wsData = (await wsRes.json()) as {
          signedIn?: boolean
          user?: null | { email?: string | null }
          orders?: WorkspaceOrder[]
        }
        setSignedIn(Boolean(wsData.signedIn || sessionEmail))
        setUserEmail(sessionEmail ?? wsData.user?.email ?? null)
        setOrders(wsData.orders ?? [])
      }
      if (keysRes.ok) {
        const keysData = (await keysRes.json()) as { keys?: ApiKeyItem[] }
        setApiKeys(keysData.keys ?? [])
      }
    } catch {
      // Ignore network errors during initial load
    }
  }

  useEffect(() => {
    async function init() {
      await loadWorkspace()
    }
    init()
  }, [])

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!loginEmail.trim()) return
    setAuthBusy(true)
    setAuthMessage(null)

    try {
      if (loginPassword.trim()) {
        try {
          await (
            authClient as unknown as {
              signInWithStrapi: (p: {
                email: string
                password: string
              }) => Promise<unknown>
            }
          ).signInWithStrapi({
            email: loginEmail.trim(),
            password: loginPassword,
          })
        } catch {
          // Fall back to workspace email session when Strapi credentials are not active
        }
      }

      const res = await fetch("/api/account/workspace", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: loginEmail.trim() }),
      })
      if (!res.ok) {
        setAuthMessage("Prijava ni uspela. Preverite e-poštni naslov.")

        return
      }
      setSignedIn(true)
      setUserEmail(loginEmail.trim().toLowerCase())
      setAuthMessage("Prijava uspešna. Delovni prostor je sinhroniziran.")
      await loadWorkspace()
    } finally {
      setAuthBusy(false)
    }
  }

  const handleSignOut = async () => {
    try {
      await authClient.signOut()
    } catch {
      // Ignore Strapi signout error
    }
    setSignedIn(false)
    setUserEmail(null)
    setAuthMessage("Uspešno ste se odjavili.")
  }

  const handleActivatePlan = async (
    paymentMethod: "card" | "bank_transfer"
  ) => {
    setPlanBusy(true)
    setPlanResult(null)
    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          sku: selectedPlanSku,
          paymentMethod,
          billingCycle,
          buyerEmail: userEmail ?? (loginEmail.trim() || undefined),
        }),
      })
      const data = (await res.json()) as {
        orderId?: string
        checkoutUrl?: string
        message?: string
        upn?: { reference: string; termDays: number }
        error?: string
      }
      if (!res.ok) {
        setPlanResult(
          data.error ?? "Zahteve za naročnino ni bilo mogoče obdelati."
        )

        return
      }
      if (data.checkoutUrl) {
        window.location.assign(data.checkoutUrl)

        return
      }
      if (data.upn) {
        setPlanResult(
          `Predračun za Revolut Business SEPA pripravljen. Referenca: ${data.upn.reference}, rok plačila ${data.upn.termDays} dni.`
        )
      } else {
        setPlanResult(
          data.message ??
            `Zahteva za paket je zabeležena (${data.orderId?.slice(0, 8) ?? ""}).`
        )
      }
    } catch {
      setPlanResult("Napaka pri povezavi s plačilnim sistemom.")
    } finally {
      setPlanBusy(false)
    }
  }

  const handleCreateApiKey = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newKeyLabel.trim()) return
    const res = await fetch("/api/account/api-keys", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ label: newKeyLabel.trim() }),
    })
    if (res.ok) {
      const data = (await res.json()) as {
        key: ApiKeyItem
        rawKey: string
      }
      setCreatedRawKey(data.rawKey)
      setCopiedKey(false)
      setApiKeys((prev) => [data.key, ...prev])
      setNewKeyLabel("")
    }
  }

  const handleRevokeApiKey = async (id: string) => {
    const res = await fetch("/api/account/api-keys", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id }),
    })
    if (res.ok) {
      setApiKeys((prev) =>
        prev.map((k) => (k.id === id ? { ...k, revoked: true } : k))
      )
    }
  }

  const activePlanOption =
    planOptions.find((p) => p.sku === selectedPlanSku) ?? planOptions[0]
  const effectivePlanPrice =
    activePlanOption &&
    billingCycle === "annual" &&
    activePlanOption.sku !== "b2b_pro_prepaid_6m"
      ? activePlanOption.annualMonthlyEur * 12
      : (activePlanOption?.monthlyEur ?? 49)

  return (
    <div className="min-h-screen bg-[var(--gp-bg)] text-[var(--gp-ink)]">
      <MarcomHeader />

      <main className="mx-auto w-full max-w-[1440px] space-y-8 px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-4 border-b border-[var(--gp-line)] pb-6 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
              Moj račun in delovni prostor
            </h1>
            <p className="mt-1 text-sm text-[var(--gp-ink-muted)]">
              Upravljajte nakupe, shranjene parcele, naročnino Pro ter API
              ključe za geodetske in projektne ekipe.
            </p>
          </div>
          {signedIn && userEmail ? (
            <div className="flex items-center gap-3 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] px-4 py-2 text-sm">
              <UserCheck
                className="h-4 w-4 text-[var(--gp-status-ok)]"
                aria-hidden="true"
              />
              <span className="font-medium">{userEmail}</span>
              <button
                type="button"
                onClick={() => {
                  void handleSignOut()
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--gp-line)] px-2.5 py-1 text-xs font-medium text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                Odjava
              </button>
            </div>
          ) : null}
        </div>

        {/* Sign-In Card when not signed in */}
        {!signedIn ? (
          <section className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm">
            <h2 className="text-lg font-bold">Prijava v račun geopodatki.si</h2>
            <p className="mt-1 text-sm text-[var(--gp-ink-muted)]">
              Vnesite svoj e-poštni naslov za dostop do preteklih nakupov,
              naročnine in API ključev.
            </p>
            <form
              onSubmit={(e) => {
                void handleSignIn(e)
              }}
              className="mt-4 grid gap-3 sm:grid-cols-3"
            >
              <input
                type="email"
                required
                value={loginEmail}
                onChange={(e) => {
                  setLoginEmail(e.target.value)
                }}
                placeholder="ime@podjetje.si"
                aria-label="E-poštni naslov"
                className="rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm outline-none focus:border-[var(--gp-accent)]"
              />
              <input
                type="password"
                value={loginPassword}
                onChange={(e) => {
                  setLoginPassword(e.target.value)
                }}
                placeholder="Geslo (neobvezno za hiter dostop)"
                aria-label="Geslo"
                className="rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm outline-none focus:border-[var(--gp-accent)]"
              />
              <button
                type="submit"
                disabled={authBusy}
                className="rounded-full bg-[var(--gp-accent-strong)] px-5 py-2 text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)] disabled:opacity-50"
              >
                {authBusy ? "Prijavljam..." : "Prijavite se"}
              </button>
            </form>
            {authMessage ? (
              <p className="mt-2 text-xs font-medium text-[var(--gp-status-ok)]">
                {authMessage}
              </p>
            ) : null}
          </section>
        ) : null}

        <div className="grid gap-6 lg:grid-cols-2">
          {/* 1. Moji nakupi in prenosi */}
          <section className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm">
            <div className="flex items-center gap-2">
              <Download
                className="h-5 w-5 text-[var(--gp-accent)]"
                aria-hidden="true"
              />
              <h2 className="text-lg font-bold">Moji nakupi in prenosi</h2>
            </div>
            <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
              Odklenjena poročila PDF in geodetski izvozi DXF/GPKG, povezani z
              vašim računom ali e-poštnim naslovom.
            </p>
            {orders.length === 0 ? (
              <div className="mt-4 rounded-xl border border-dashed border-[var(--gp-line)] p-4 text-sm text-[var(--gp-ink-muted)]">
                Trenutno nimate zabeleženih plačanih naročil. Izberite parcelo
                na{" "}
                <Link
                  href="/"
                  className="font-medium text-[var(--gp-accent)] underline"
                >
                  zemljevidu
                </Link>{" "}
                ali preverite primer na{" "}
                <Link
                  href="/analiza/1735/118"
                  className="font-medium text-[var(--gp-accent)] underline"
                >
                  /analiza/1735/118
                </Link>
                .
              </div>
            ) : (
              <ul className="mt-4 space-y-3">
                {orders.map((order) => (
                  <li
                    key={order.orderId}
                    className="flex flex-col justify-between gap-2 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3 text-sm sm:flex-row sm:items-center"
                  >
                    <div>
                      <p className="font-semibold">
                        Naročilo {order.orderId.slice(0, 8)}
                      </p>
                      <p className="text-xs text-[var(--gp-ink-muted)]">
                        {order.paymentState} · {order.parcelEid ?? "B2B zakup"}
                      </p>
                    </div>
                    {order.koId && order.parcelNumber ? (
                      <div className="flex flex-wrap gap-2 text-xs">
                        <a
                          href={`/analiza/${order.koId}/${encodeURIComponent(order.parcelNumber)}/dokument.pdf?orderId=${order.orderId}`}
                          className="rounded-lg border border-[var(--gp-line)] px-2.5 py-1 font-medium hover:border-[var(--gp-accent)]"
                        >
                          dokument.pdf
                        </a>
                        <a
                          href={`/analiza/${order.koId}/${encodeURIComponent(order.parcelNumber)}/skica.dxf?orderId=${order.orderId}`}
                          className="rounded-lg border border-[var(--gp-line)] px-2.5 py-1 font-medium hover:border-[var(--gp-accent)]"
                        >
                          skica.dxf
                        </a>
                        <a
                          href={`/analiza/${order.koId}/${encodeURIComponent(order.parcelNumber)}/skica.gpkg?orderId=${order.orderId}`}
                          className="rounded-lg border border-[var(--gp-line)] px-2.5 py-1 font-medium hover:border-[var(--gp-accent)]"
                        >
                          skica.gpkg
                        </a>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* 2. Shranjene parcele in projekti */}
          <section className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Layers
                  className="h-5 w-5 text-[var(--gp-accent)]"
                  aria-hidden="true"
                />
                <h2 className="text-lg font-bold">
                  Shranjene parcele in projekti
                </h2>
              </div>
              <Link
                href="/moje/parcele"
                className="text-xs font-semibold text-[var(--gp-accent)] underline"
              >
                Odprite delovni prostor
              </Link>
            </div>
            <div className="mt-4 space-y-3">
              {mergedGroups.length > 0 ? (
                <div className="space-y-2">
                  <p className="text-xs font-semibold tracking-wide text-[var(--gp-ink-muted)] uppercase">
                    Združene gradbene parcele
                  </p>
                  {mergedGroups.map((g) => (
                    <div
                      key={`${g.ko}-${g.parcels.join(",")}`}
                      className="flex items-center justify-between rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] px-3 py-2 text-sm"
                    >
                      <span>
                        k.o. {g.ko} · {g.parcels.join(", ")} (
                        {formatAreaM2(g.areaM2)})
                      </span>
                      <Link
                        href={`/analiza/${encodeURIComponent(g.ko)}/${encodeURIComponent(g.parcels[0] ?? "")}?parcels=${encodeURIComponent(g.parcels.join(","))}`}
                        className="text-xs font-semibold text-[var(--gp-accent)] underline"
                      >
                        Analiza
                      </Link>
                    </div>
                  ))}
                </div>
              ) : null}

              {savedParcels.length === 0 && mergedGroups.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[var(--gp-line)] p-4 text-sm text-[var(--gp-ink-muted)]">
                  Shranjene parcele iz brskalnika se prikažejo tukaj. Dodajte
                  parcele na zemljevidu ali v{" "}
                  <Link
                    href="/moje/parcele"
                    className="font-medium text-[var(--gp-accent)] underline"
                  >
                    Moje parcele
                  </Link>
                  .
                </p>
              ) : (
                <div className="space-y-2">
                  {savedParcels.slice(0, 5).map((p) => (
                    <div
                      key={p.eid}
                      className="flex items-center justify-between rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] px-3 py-2 text-sm"
                    >
                      <span>
                        k.o. {p.koId} {p.koName} · {p.parcelNumber} (
                        {formatAreaM2(p.areaOfficialM2)})
                      </span>
                      <div className="flex gap-3 text-xs font-semibold">
                        <Link
                          href={`/povzetek/${p.koId}/${encodeURIComponent(p.parcelNumber.replaceAll("/", "-"))}`}
                          className="text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
                        >
                          Povzetek
                        </Link>
                        <Link
                          href={`/analiza/${p.koId}/${encodeURIComponent(p.parcelNumber.replaceAll("/", "-"))}`}
                          className="text-[var(--gp-accent)] underline"
                        >
                          Analiza
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* 3. Naročnina in poraba */}
          <section className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm">
            <div className="flex items-center gap-2">
              <Users
                className="h-5 w-5 text-[var(--gp-accent)]"
                aria-hidden="true"
              />
              <h2 className="text-lg font-bold">Naročnina in poraba</h2>
            </div>

            <div className="mt-4 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-4">
              <div className="flex items-center justify-between text-sm">
                <span className="font-semibold">Aktivni paket: Brezplačni</span>
                <span className="gp-num text-xs text-[var(--gp-ink-muted)]">
                  0 / 0 paketov v tem mesecu
                </span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--gp-surface-muted)]">
                <div className="h-full w-0 bg-[var(--gp-accent)]" />
              </div>
            </div>

            <div className="mt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="racun-plan-select"
                  className="text-xs font-semibold text-[var(--gp-ink)]"
                >
                  Izberite paket za aktivacijo:
                </label>
                <div className="inline-flex rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setBillingCycle("monthly")
                    }}
                    className={`rounded-full px-3 py-1 font-semibold ${
                      billingCycle === "monthly"
                        ? "bg-[var(--gp-surface)] text-[var(--gp-ink)]"
                        : "text-[var(--gp-ink-muted)]"
                    }`}
                  >
                    Mesečno
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBillingCycle("annual")
                    }}
                    className={`rounded-full px-3 py-1 font-semibold ${
                      billingCycle === "annual"
                        ? "bg-[var(--gp-surface)] text-[var(--gp-ink)]"
                        : "text-[var(--gp-ink-muted)]"
                    }`}
                  >
                    Letno (-20 %)
                  </button>
                </div>
              </div>

              <select
                id="racun-plan-select"
                value={selectedPlanSku}
                onChange={(e) => {
                  setSelectedPlanSku(e.target.value)
                }}
                className="w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm"
              >
                {planOptions.map((opt) => (
                  <option key={opt.sku} value={opt.sku}>
                    {opt.nameSl} —{" "}
                    {formatEur(
                      billingCycle === "annual" &&
                        opt.sku !== "b2b_pro_prepaid_6m"
                        ? opt.annualMonthlyEur * 12
                        : opt.monthlyEur
                    )}
                  </option>
                ))}
              </select>

              <p className="text-xs text-[var(--gp-ink-muted)]">
                Znesek za plačilo:{" "}
                <strong className="gp-num text-[var(--gp-ink)]">
                  {formatEur(effectivePlanPrice)}
                </strong>{" "}
                · {NON_VAT_PRICE_LABEL}
              </p>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={planBusy}
                  onClick={() => {
                    void handleActivatePlan("card")
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--gp-accent-strong)] px-4 py-2 text-xs font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)] disabled:opacity-50"
                >
                  <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
                  Aktivirajte s kartico (Stripe)
                </button>
                <button
                  type="button"
                  disabled={planBusy}
                  onClick={() => {
                    void handleActivatePlan("bank_transfer")
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-4 py-2 text-xs font-semibold text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)] disabled:opacity-50"
                >
                  <Landmark className="h-3.5 w-3.5" aria-hidden="true" />
                  Predračun Revolut Business SEPA
                </button>
              </div>
              {planResult ? (
                <p className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3 text-xs text-[var(--gp-ink)]">
                  {planResult}
                </p>
              ) : null}

              {/* Team seats management */}
              <div className="border-t border-[var(--gp-line)] pt-4">
                <p className="text-xs font-semibold text-[var(--gp-ink)]">
                  Upravljanje sedežev ekipe (Pro+: 3 uporabniki, Studio: 5
                  uporabnikov)
                </p>
                <div className="mt-2 flex gap-2">
                  <input
                    type="email"
                    value={newSeatEmail}
                    onChange={(e) => {
                      setNewSeatEmail(e.target.value)
                    }}
                    placeholder="sodelavec@podjetje.si"
                    className="min-w-0 flex-1 rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-1.5 text-xs outline-none focus:border-[var(--gp-accent)]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        !(
                          newSeatEmail.includes("@") &&
                          teamSeats.length < 5 &&
                          !teamSeats.includes(newSeatEmail.trim())
                        )
                      ) {
                        return
                      }

                      setTeamSeats((prev) => [...prev, newSeatEmail.trim()])
                      setNewSeatEmail("")
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--gp-line-control)] px-3 py-1.5 text-xs font-semibold hover:border-[var(--gp-accent)]"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Dodajte
                  </button>
                </div>
                {teamSeats.length > 0 ? (
                  <ul className="mt-2 space-y-1 text-xs">
                    {teamSeats.map((email) => (
                      <li
                        key={email}
                        className="flex items-center justify-between rounded-lg bg-[var(--gp-bg)] px-2.5 py-1"
                      >
                        <span>{email}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setTeamSeats((prev) =>
                              prev.filter((s) => s !== email)
                            )
                          }}
                          className="text-[var(--gp-ink-muted)] hover:text-[var(--gp-status-warn)]"
                          aria-label={`Odstranite ${email}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </div>
          </section>

          {/* 4. API ključi */}
          <section className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Key
                  className="h-5 w-5 text-[var(--gp-accent)]"
                  aria-hidden="true"
                />
                <h2 className="text-lg font-bold">API ključi (X-API-Key)</h2>
              </div>
              <Link
                href="/api-docs"
                className="text-xs font-semibold text-[var(--gp-accent)] underline"
              >
                API dokumentacija
              </Link>
            </div>
            <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
              Ustvarite ključ za programski dostop prek glave{" "}
              <code className="rounded bg-[var(--gp-surface-muted)] px-1 py-0.5 font-mono">
                X-API-Key
              </code>
              . Skrivni ključ je prikazan samo ob ustvarjanju.
            </p>

            <form
              onSubmit={(e) => {
                void handleCreateApiKey(e)
              }}
              className="mt-4 flex gap-2"
            >
              <input
                type="text"
                value={newKeyLabel}
                onChange={(e) => {
                  setNewKeyLabel(e.target.value)
                }}
                placeholder="npr. QGIS vtičnik ali produkcija"
                aria-label="Oznaka API ključa"
                className="min-w-0 flex-1 rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm outline-none focus:border-[var(--gp-accent)]"
              />
              <button
                type="submit"
                disabled={!newKeyLabel.trim()}
                className="shrink-0 rounded-xl bg-[var(--gp-accent-strong)] px-4 py-2 text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)] disabled:opacity-50"
              >
                Ustvarite ključ
              </button>
            </form>

            {createdRawKey ? (
              <div className="mt-3 rounded-xl border border-[var(--gp-status-ok)]/40 bg-[var(--gp-bg)] p-3 text-xs">
                <p className="font-semibold text-[var(--gp-status-ok)]">
                  Nov API ključ (kopirajte takoj, kasneje ne bo več viden):
                </p>
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <code className="font-mono break-all text-[var(--gp-ink)]">
                    {createdRawKey}
                  </code>
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(createdRawKey)
                      setCopiedKey(true)
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--gp-line)] px-2 py-1 font-semibold"
                  >
                    {copiedKey ? (
                      <Check className="h-3.5 w-3.5 text-[var(--gp-status-ok)]" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedKey ? "Kopirano" : "Kopirajte"}
                  </button>
                </div>
              </div>
            ) : null}

            <div className="mt-4 space-y-2">
              {apiKeys.length === 0 ? (
                <p className="text-xs text-[var(--gp-ink-muted)]">
                  Še nimate ustvarjenih API ključev.
                </p>
              ) : (
                apiKeys.map((k) => (
                  <div
                    key={k.id}
                    className="flex items-center justify-between rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-semibold">
                        {k.label}{" "}
                        {k.revoked ? (
                          <span className="text-[var(--gp-status-warn)]">
                            (Preklican)
                          </span>
                        ) : null}
                      </p>
                      <p className="font-mono text-[var(--gp-ink-muted)]">
                        {k.prefix}... · {k.requestCount} zahtev
                      </p>
                    </div>
                    {!k.revoked ? (
                      <button
                        type="button"
                        onClick={() => {
                          void handleRevokeApiKey(k.id)
                        }}
                        className="rounded-lg border border-[var(--gp-line)] px-2.5 py-1 font-medium text-[var(--gp-status-warn)] hover:border-[var(--gp-status-warn)]"
                      >
                        Prekličite
                      </button>
                    ) : null}
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </main>

      <MarcomFooter />
    </div>
  )
}
