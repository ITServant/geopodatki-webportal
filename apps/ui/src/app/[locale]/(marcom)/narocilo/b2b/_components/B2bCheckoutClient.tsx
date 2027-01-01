"use client"

import {
  formatRfReferenceDisplay,
  formatShortOrderId,
  type PriceVersionDisplay,
} from "@itservant/mod-ops"
import {
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  CreditCard,
  Landmark,
  ShieldCheck,
} from "lucide-react"
import { useState } from "react"

import {
  CompanyAutocomplete,
  type CompanyCandidate,
} from "@/components/billing/CompanyAutocomplete"
import { captureUmamiException, trackUmamiEvent } from "@/lib/analytics"
import { formatEur } from "@/lib/format-si"
import { Link } from "@/lib/navigation"

const REVOLUT_SEPA_EXPLAINER =
  "Prejemnik: ECO-VIVO d.o.o., Krakovska ulica 35, 1000 Ljubljana · Banka: Revolut Bank UAB (LT IBAN) · SEPA nakazilo v EUR brez dodatnih stroškov."

function formatIbanGroups(iban: string): string {
  return iban
    .replaceAll(/\s+/g, "")
    .toUpperCase()
    .replaceAll(/(.{4})(?=.)/g, "$1 ")
}

export function B2bCheckoutClient({
  plans,
  initialPlanSku,
  initialBillingCycle,
  sessionEmail,
  nonVatLabel,
}: {
  readonly plans: readonly PriceVersionDisplay[]
  readonly initialPlanSku: string
  readonly initialBillingCycle: "monthly" | "annual"
  readonly sessionEmail: string | null
  readonly nonVatLabel: string
}) {
  const initialPlan =
    plans.find((p) => p.sku === initialPlanSku) ??
    plans.find((p) => p.sku === "b2b_pro_plus_monthly") ??
    plans[0]

  const [selectedSku, setSelectedSku] = useState(
    initialPlan?.sku ?? initialPlanSku
  )
  const [billingCycle, setBillingCycle] = useState<"monthly" | "annual">(
    initialBillingCycle
  )
  const [paymentMethod, setPaymentMethod] = useState<"card" | "bank_transfer">(
    "card"
  )

  const [companyId, setCompanyId] = useState<string | null>(null)
  const [companyName, setCompanyName] = useState("")
  const [taxNumber, setTaxNumber] = useState("")
  const [companyAddress, setCompanyAddress] = useState("")
  const [companyPostalCode, setCompanyPostalCode] = useState("")
  const [companyCity, setCompanyCity] = useState("")
  const [workEmail, setWorkEmail] = useState(sessionEmail ?? "")

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [promoInput, setPromoInput] = useState("")
  const [promoBusy, setPromoBusy] = useState(false)
  const [promoError, setPromoError] = useState<string | null>(null)
  const [appliedPromo, setAppliedPromo] = useState<null | {
    code: string
    discountType: "free_100" | "percent" | "fixed_eur"
    discountValue: number
    discountedAmountEur: number
  }>(null)
  const [promoResult, setPromoResult] = useState<null | {
    orderId: string
    code: string
  }>(null)
  const [sepaResult, setSepaResult] = useState<null | {
    orderId: string
    amountEur: number
    magicLinkSent: boolean
    sepa: {
      reference: string
      iban: string
      bic: string
      recipientName: string
      dueDateSl: string
      purpose: string
    }
  }>(null)

  const activePlan = plans.find((p) => p.sku === selectedSku) ?? plans[0]
  const isCreditPack = activePlan?.billingPeriod === "one_off"
  const baseAmount =
    !isCreditPack && billingCycle === "annual" && activePlan?.annualMonthlyEur
      ? activePlan.annualMonthlyEur * 12
      : (activePlan?.amountEur ?? 0)
  const effectiveAmount = appliedPromo
    ? appliedPromo.discountedAmountEur
    : baseAmount

  const handleApplyPromo = async () => {
    const cleanCode = promoInput.trim().toUpperCase()
    if (!cleanCode || !activePlan) return
    setPromoBusy(true)
    setPromoError(null)
    try {
      const res = await fetch("/api/promo/validate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: cleanCode, sku: activePlan.sku }),
      })
      const data = (await res.json()) as {
        valid?: boolean
        code?: string
        discountType?: "free_100" | "percent" | "fixed_eur"
        discountValue?: number
        error?: string
        errorMessage?: string
      }
      if (!res.ok || !data.valid) {
        setAppliedPromo(null)
        trackUmamiEvent("b2b_promo_result", {
          sku: activePlan.sku,
          status: "invalid",
        })
        setPromoError(
          data.errorMessage ??
            data.error ??
            "Promocijska koda ni veljavna za izbrani paket."
        )

        return
      }
      const dType = data.discountType ?? "free_100"
      const dVal = Number(data.discountValue ?? 100)
      const discounted =
        dType === "free_100"
          ? 0
          : dType === "percent"
            ? Math.max(0, Number((baseAmount * (1 - dVal / 100)).toFixed(2)))
            : Math.max(0, Number((baseAmount - dVal).toFixed(2)))
      setAppliedPromo({
        code: data.code ?? cleanCode,
        discountType: dType,
        discountValue: dVal,
        discountedAmountEur: discounted,
      })
      trackUmamiEvent("b2b_promo_result", {
        sku: activePlan.sku,
        status: "applied",
      })
    } catch (err) {
      trackUmamiEvent("b2b_promo_result", {
        sku: activePlan.sku,
        status: "invalid",
      })
      captureUmamiException(err, "b2b_promo")
      setPromoError("Preverjanje kode trenutno ni uspelo.")
    } finally {
      setPromoBusy(false)
    }
  }

  const handleCompanySelect = (c: CompanyCandidate) => {
    setCompanyId(c.id ?? null)
    setCompanyName(c.name)
    setTaxNumber(c.taxId)
    setCompanyAddress(c.address ?? "")
    setCompanyPostalCode(c.postalCode ?? "")
    setCompanyCity(c.city ?? "")
  }

  const currentReturnUrl = `/narocilo/b2b?plan=${encodeURIComponent(selectedSku)}${
    billingCycle === "annual" && !isCreditPack ? "&billing=annual" : ""
  }`

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activePlan) return
    if (!companyName.trim() || !taxNumber.trim()) {
      setError("Poiščite podjetje ali vnesite naziv podjetja in 8-mestno DŠ.")

      return
    }
    if (!workEmail.trim() || !workEmail.includes("@")) {
      setError("Vnesite veljaven službeni e-naslov.")

      return
    }

    setBusy(true)
    setError(null)
    setSepaResult(null)
    trackUmamiEvent("b2b_checkout_start", {
      sku: activePlan.sku,
      billing_cycle: isCreditPack ? "monthly" : billingCycle,
      method: paymentMethod,
    })
    try {
      const res = await fetch("/api/checkout/b2b", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          sku: activePlan.sku,
          billingCycle: isCreditPack ? "monthly" : billingCycle,
          paymentMethod,
          workEmail: workEmail.trim(),
          companyName: companyName.trim(),
          taxNumber: taxNumber.trim(),
          companyAddress: companyAddress.trim(),
          companyPostalCode: companyPostalCode.trim(),
          companyCity: companyCity.trim(),
          companyId,
          promoCode: appliedPromo?.code ?? null,
        }),
      })
      const data = (await res.json()) as {
        error?: string
        checkoutUrl?: string
        orderId?: string
        paymentMethod?: string
        amountEur?: number
        promoCode?: string
        magicLinkSent?: boolean
        sepa?: {
          reference: string
          iban: string
          bic: string
          recipientName: string
          dueDateSl: string
          purpose: string
        }
      }
      if (!res.ok) {
        trackUmamiEvent("b2b_checkout_error", {
          sku: activePlan.sku,
          method: paymentMethod,
          error_code: `http_${String(res.status)}`,
        })
        setError(data.error ?? "Naročila ni bilo mogoče ustvariti.")

        return
      }
      if (data.checkoutUrl) {
        window.location.assign(data.checkoutUrl)

        return
      }
      if (data.paymentMethod === "promo_100" && data.orderId) {
        trackUmamiEvent("b2b_checkout_complete", {
          sku: activePlan.sku,
          billing_cycle: isCreditPack ? "monthly" : billingCycle,
          method: "promo_100",
        })
        setPromoResult({
          orderId: data.orderId,
          code: data.promoCode ?? appliedPromo?.code ?? "",
        })

        return
      }
      if (data.sepa && data.orderId) {
        trackUmamiEvent("b2b_checkout_complete", {
          sku: activePlan.sku,
          billing_cycle: isCreditPack ? "monthly" : billingCycle,
          method: "bank_transfer",
        })
        setSepaResult({
          orderId: data.orderId,
          amountEur: data.amountEur ?? effectiveAmount,
          magicLinkSent: Boolean(data.magicLinkSent),
          sepa: data.sepa,
        })
      }
    } catch (err) {
      trackUmamiEvent("b2b_checkout_error", {
        sku: activePlan.sku,
        method: paymentMethod,
        error_code: "network_error",
      })
      captureUmamiException(err, "b2b_checkout")
      setError("Napaka pri povezavi s strežnikom. Poskusite znova.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <Link
          href="/cenik?tab=podjetja"
          className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--gp-accent)] hover:underline"
        >
          ← Nazaj na cenik za podjetja
        </Link>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
          Sklenitev poslovnega paketa
        </h1>
        <p className="text-sm text-[var(--gp-ink-muted)]">
          Vnesite podatke podjetja in izberite način plačila. Vstop v vaš račun
          uredimo samodejno brez gesla.
        </p>
      </div>

      <div className="grid gap-8 lg:grid-cols-[1.35fr_0.9fr] lg:items-start">
        {/* Left: Checkout Form */}
        <form
          noValidate
          onSubmit={(e) => void handleSubmit(e)}
          className="umami-block space-y-6"
        >
          {!sessionEmail ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] px-4 py-3 text-xs">
              <span className="text-[var(--gp-ink-muted)]">
                Že imate račun pri geopodatki.si?
              </span>
              <Link
                href={`/racun?redirect=${encodeURIComponent(currentReturnUrl)}`}
                className="inline-flex items-center gap-1 font-semibold text-[var(--gp-accent)] hover:underline"
              >
                Prijavite se z enim klikom
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          ) : null}

          {/* Korak 1: Podatki o podjetju in kontakt */}
          <section className="space-y-4 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--gp-accent)] text-xs font-bold text-[var(--gp-accent-contrast)]">
                1
              </span>
              <h2 className="text-lg font-bold">
                Podatki o podjetju in kontakt
              </h2>
            </div>

            <CompanyAutocomplete
              onSelect={handleCompanySelect}
              label="Poiščite podjetje v registru FURS / VIES"
              placeholder="Naziv podjetja ali 8-mestna davčna številka (npr. 12345678)"
            />

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label
                  htmlFor="b2b-company-name"
                  className="mb-1 block text-xs font-semibold text-[var(--gp-ink)]"
                >
                  Naziv podjetja *
                </label>
                <input
                  id="b2b-company-name"
                  type="text"
                  required
                  value={companyName}
                  onChange={(e) => {
                    setCompanyName(e.target.value)
                    setCompanyId(null)
                  }}
                  placeholder="npr. Geodetski biro d.o.o."
                  className="w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm outline-none focus:border-[var(--gp-accent)]"
                />
              </div>

              <div>
                <label
                  htmlFor="b2b-tax-number"
                  className="mb-1 block text-xs font-semibold text-[var(--gp-ink)]"
                >
                  Davčna številka (DŠ) *
                </label>
                <input
                  id="b2b-tax-number"
                  type="text"
                  required
                  value={taxNumber}
                  onChange={(e) => {
                    setTaxNumber(e.target.value)
                    setCompanyId(null)
                  }}
                  placeholder="12345678"
                  className="w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm outline-none focus:border-[var(--gp-accent)]"
                />
              </div>

              <div>
                <label
                  htmlFor="b2b-work-email"
                  className="mb-1 block text-xs font-semibold text-[var(--gp-ink)]"
                >
                  Službeni e-naslov *
                </label>
                <input
                  id="b2b-work-email"
                  type="email"
                  required
                  value={workEmail}
                  onChange={(e) => setWorkEmail(e.target.value)}
                  placeholder="ime@podjetje.si"
                  className="w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm outline-none focus:border-[var(--gp-accent)]"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="b2b-address"
                  className="mb-1 block text-xs font-semibold text-[var(--gp-ink)]"
                >
                  Naslov sedeža
                </label>
                <input
                  id="b2b-address"
                  type="text"
                  value={companyAddress}
                  onChange={(e) => setCompanyAddress(e.target.value)}
                  placeholder="Ulica in hišna številka"
                  className="w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm outline-none focus:border-[var(--gp-accent)]"
                />
              </div>

              <div>
                <label
                  htmlFor="b2b-postal"
                  className="mb-1 block text-xs font-semibold text-[var(--gp-ink)]"
                >
                  Poštna številka
                </label>
                <input
                  id="b2b-postal"
                  type="text"
                  value={companyPostalCode}
                  onChange={(e) => setCompanyPostalCode(e.target.value)}
                  placeholder="1000"
                  className="w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm outline-none focus:border-[var(--gp-accent)]"
                />
              </div>

              <div>
                <label
                  htmlFor="b2b-city"
                  className="mb-1 block text-xs font-semibold text-[var(--gp-ink)]"
                >
                  Kraj
                </label>
                <input
                  id="b2b-city"
                  type="text"
                  value={companyCity}
                  onChange={(e) => setCompanyCity(e.target.value)}
                  placeholder="Ljubljana"
                  className="w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm outline-none focus:border-[var(--gp-accent)]"
                />
              </div>
            </div>
          </section>

          {/* Korak 2: Način plačila */}
          <section className="space-y-4 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--gp-accent)] text-xs font-bold text-[var(--gp-accent-contrast)]">
                2
              </span>
              <h2 className="text-lg font-bold">Način plačila</h2>
            </div>

            <div className="grid gap-3 sm:grid-cols-2" role="radiogroup">
              <button
                type="button"
                role="radio"
                aria-checked={paymentMethod === "card"}
                onClick={() => setPaymentMethod("card")}
                className={`flex flex-col items-start gap-1.5 rounded-xl border p-4 text-left transition ${
                  paymentMethod === "card"
                    ? "border-[var(--gp-accent-strong)] bg-[var(--gp-surface-muted)] ring-2 ring-[var(--gp-accent-strong)]/20"
                    : "border-[var(--gp-line-control)] hover:border-[var(--gp-accent)]"
                }`}
              >
                <span className="inline-flex items-center gap-2 text-sm font-bold text-[var(--gp-ink)]">
                  <CreditCard className="h-4 w-4 text-[var(--gp-accent)]" />
                  Kartično plačilo
                </span>
                <span className="text-xs text-[var(--gp-ink-muted)]">
                  Takojšnja aktivacija preko Stripe (Visa, Mastercard, Apple
                  Pay).
                </span>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={paymentMethod === "bank_transfer"}
                onClick={() => setPaymentMethod("bank_transfer")}
                className={`flex flex-col items-start gap-1.5 rounded-xl border p-4 text-left transition ${
                  paymentMethod === "bank_transfer"
                    ? "border-[var(--gp-accent-strong)] bg-[var(--gp-surface-muted)] ring-2 ring-[var(--gp-accent-strong)]/20"
                    : "border-[var(--gp-line-control)] hover:border-[var(--gp-accent)]"
                }`}
              >
                <span className="inline-flex items-center gap-2 text-sm font-bold text-[var(--gp-ink)]">
                  <Landmark className="h-4 w-4 text-[var(--gp-accent)]" />
                  SEPA predračun
                </span>
                <span className="text-xs text-[var(--gp-ink-muted)]">
                  PDF predračun na e-naslov, aktivacija takoj ob prejemu
                  plačila.
                </span>
              </button>
            </div>

            {error ? (
              <p
                role="alert"
                className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-medium text-[var(--gp-status-warn)]"
              >
                {error}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-full bg-[var(--gp-accent-strong)] px-6 py-3 text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)] disabled:opacity-50"
            >
              {busy
                ? "Pripravljam naročilo..."
                : paymentMethod === "card"
                  ? "Nadaljujte na kartično plačilo →"
                  : "Izdajte SEPA predračun →"}
            </button>

            {promoResult ? (
              <div className="space-y-1 rounded-xl border border-[var(--gp-status-ok)]/40 bg-[var(--gp-status-ok)]/5 p-4 text-xs">
                <p className="flex items-center gap-2 font-semibold text-[var(--gp-ink)]">
                  <CheckCircle2 className="h-4 w-4 text-[var(--gp-status-ok)]" />
                  Naročilo potrjeno s kodo {promoResult.code} (0,00 €)
                </p>
                <p className="text-[var(--gp-ink-muted)]">
                  Dostop je aktiviran ({formatShortOrderId(promoResult.orderId)}
                  ). Nadaljujte v{" "}
                  <Link
                    href="/racun"
                    className="font-semibold text-[var(--gp-accent)] underline"
                  >
                    Moj račun
                  </Link>
                  .
                </p>
              </div>
            ) : null}

            {sepaResult ? (
              <div className="space-y-2 rounded-xl border border-[var(--gp-status-ok)]/40 bg-[var(--gp-bg)] p-4 text-xs">
                <p className="inline-flex items-center gap-1.5 text-sm font-bold text-[var(--gp-ink)]">
                  <CheckCircle2 className="h-4 w-4 text-[var(--gp-status-ok)]" />
                  SEPA predračun izdan ({formatShortOrderId(sepaResult.orderId)}
                  )
                </p>
                <div className="grid gap-1 text-[var(--gp-ink-muted)]">
                  <p>
                    Prejemnik:{" "}
                    <strong className="text-[var(--gp-ink)]">
                      {sepaResult.sepa.recipientName}
                    </strong>
                  </p>
                  <p>
                    IBAN:{" "}
                    <strong className="font-mono text-[var(--gp-ink)]">
                      {formatIbanGroups(sepaResult.sepa.iban)}
                    </strong>{" "}
                    (BIC {sepaResult.sepa.bic})
                  </p>
                  <p className="text-[11px] leading-snug text-[var(--gp-ink-muted)]">
                    {REVOLUT_SEPA_EXPLAINER}
                  </p>
                  <p>
                    Sklic:{" "}
                    <strong className="font-mono text-[var(--gp-ink)]">
                      {formatRfReferenceDisplay(sepaResult.sepa.reference)}
                    </strong>{" "}
                    · Rok: {sepaResult.sepa.dueDateSl}
                  </p>
                  <p>
                    Znesek:{" "}
                    <strong className="gp-num text-[var(--gp-ink)]">
                      {formatEur(sepaResult.amountEur)}
                    </strong>
                  </p>
                </div>
                {sepaResult.magicLinkSent ? (
                  <p className="pt-1 font-medium text-[var(--gp-accent)]">
                    Na naslov {workEmail} smo poslali tudi povezavo za enoklikno
                    prijavo v vaš račun.
                  </p>
                ) : null}
              </div>
            ) : null}
          </section>
        </form>

        {/* Right: Sticky Summary */}
        <aside className="space-y-4 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm lg:sticky lg:top-24">
          <div className="space-y-2">
            <label
              htmlFor="b2b-plan-select"
              className="block text-xs font-semibold tracking-wide text-[var(--gp-ink-muted)] uppercase"
            >
              Izbrani paket
            </label>
            <select
              id="b2b-plan-select"
              value={selectedSku}
              onChange={(e) => {
                setSelectedSku(e.target.value)
                setAppliedPromo(null)
                setPromoError(null)
              }}
              className="w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm font-semibold text-[var(--gp-ink)] outline-none focus:border-[var(--gp-accent)]"
            >
              {plans.map((p) => (
                <option key={p.sku} value={p.sku}>
                  {p.nameSl} ({formatEur(p.amountEur)})
                </option>
              ))}
            </select>
          </div>

          {!isCreditPack && activePlan?.annualMonthlyEur ? (
            <div className="flex gap-1 rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-1 text-xs">
              <button
                type="button"
                onClick={() => {
                  setBillingCycle("monthly")
                  setAppliedPromo(null)
                  setPromoError(null)
                }}
                className={`flex-1 rounded-full px-3 py-1 font-semibold transition ${
                  billingCycle === "monthly"
                    ? "bg-[var(--gp-surface)] text-[var(--gp-ink)] shadow-sm"
                    : "text-[var(--gp-ink-muted)]"
                }`}
              >
                Mesečno
              </button>
              <button
                type="button"
                onClick={() => {
                  setBillingCycle("annual")
                  setAppliedPromo(null)
                  setPromoError(null)
                }}
                className={`flex-1 rounded-full px-3 py-1 font-semibold transition ${
                  billingCycle === "annual"
                    ? "bg-[var(--gp-surface)] text-[var(--gp-ink)] shadow-sm"
                    : "text-[var(--gp-ink-muted)]"
                }`}
              >
                Letno (-20 %)
              </button>
            </div>
          ) : null}

          <div className="border-y border-[var(--gp-line)] py-4">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-sm text-[var(--gp-ink-muted)]">
                Skupaj za plačilo
              </span>
              <span className="gp-num text-2xl font-bold text-[var(--gp-ink)]">
                {formatEur(effectiveAmount)}
              </span>
            </div>
            <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
              {isCreditPack
                ? "Enkraten nakup · veljavnost 12 mesecev"
                : billingCycle === "annual"
                  ? "Letno obračunsko obdobje (prihranek 20 %)"
                  : "Mesečna naročnina · preklic kadarkoli"}
            </p>
            <div className="mt-3 space-y-2 border-t border-[var(--gp-line)] pt-3">
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={promoInput}
                  onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                  placeholder="Promocijska koda"
                  aria-label="Promocijska koda"
                  className="min-w-0 flex-1 rounded-lg border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-2.5 py-1.5 font-mono text-xs text-[var(--gp-ink)] uppercase outline-none focus:border-[var(--gp-accent)]"
                />
                <button
                  type="button"
                  disabled={promoBusy || !promoInput.trim()}
                  onClick={() => void handleApplyPromo()}
                  className="shrink-0 rounded-lg border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--gp-ink)] hover:border-[var(--gp-accent)] disabled:opacity-50"
                >
                  {promoBusy ? "..." : "Uporabi"}
                </button>
              </div>
              {appliedPromo ? (
                <div className="flex items-center justify-between text-[11px] text-[var(--gp-status-ok)]">
                  <span>
                    Koda <strong>{appliedPromo.code}</strong> uporabljena (
                    {formatEur(baseAmount)} → {formatEur(effectiveAmount)})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setAppliedPromo(null)
                      setPromoInput("")
                    }}
                    className="text-[var(--gp-ink-muted)] underline hover:text-[var(--gp-ink)]"
                  >
                    Odstrani
                  </button>
                </div>
              ) : null}
              {promoError ? (
                <p className="text-[11px] text-[var(--gp-status-err)]">
                  {promoError}
                </p>
              ) : null}
            </div>
            <p className="mt-1 text-[11px] font-medium text-[var(--gp-ink-muted)]">
              {nonVatLabel}
            </p>
          </div>

          {activePlan && activePlan.featuresSl.length > 0 ? (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[var(--gp-ink)]">
                Vključene kvote in funkcionalnosti:
              </p>
              <ul className="space-y-1.5 text-xs text-[var(--gp-ink-muted)]">
                {activePlan.featuresSl.map((feat) => (
                  <li key={feat} className="flex items-start gap-2">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--gp-status-ok)]" />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="space-y-2 rounded-xl bg-[var(--gp-surface-muted)] p-3.5 text-xs text-[var(--gp-ink-muted)]">
            <p className="flex items-center gap-2 font-medium text-[var(--gp-ink)]">
              <Building2 className="h-4 w-4 text-[var(--gp-accent)]" />
              FURS in VIES samodejno preverjanje
            </p>
            <p className="flex items-center gap-2 font-medium text-[var(--gp-ink)]">
              <ShieldCheck className="h-4 w-4 text-[var(--gp-status-ok)]" />
              Varen vstop v vaš račun brez gesla
            </p>
          </div>
        </aside>
      </div>
    </div>
  )
}
