"use client"

import { NON_VAT_PRICE_LABEL } from "@itservant/mod-ops"
import { CheckCircle2, CreditCard, Landmark, Tag } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState } from "react"

import { formatEur } from "@/lib/format-si"

interface UnlockOption {
  sku: string
  title: string
  price: number
  desc: string
}

export function AnalizaUnlockClient({
  koId,
  parcelNumber,
  parcelEid,
  unlockOptions,
}: {
  readonly koId: number
  readonly parcelNumber: string
  readonly parcelEid: string
  readonly unlockOptions: readonly UnlockOption[]
}) {
  const router = useRouter()
  const [selectedSku, setSelectedSku] = useState(
    unlockOptions[2]?.sku ?? "bundle_pdf_dxf"
  )
  const [paymentMethod, setPaymentMethod] = useState<"card" | "bank_transfer">(
    "card"
  )
  const [promoCode, setPromoCode] = useState("")
  const [promoBusy, setPromoBusy] = useState(false)
  const [promoError, setPromoError] = useState<string | null>(null)
  const [promoSuccess, setPromoSuccess] = useState<string | null>(null)

  const [checkoutBusy, setCheckoutBusy] = useState(false)
  const [checkoutError, setCheckoutError] = useState<string | null>(null)
  const [checkoutResult, setCheckoutResult] = useState<null | {
    orderId: string
    paymentMethod: string
    amountEur: number
    taxClause: string
    upn?: { reference: string; purpose: string; termDays: number }
  }>(null)

  const activeOption =
    unlockOptions.find((o) => o.sku === selectedSku) ?? unlockOptions[0]

  const handleApplyPromo = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!promoCode.trim()) return
    setPromoBusy(true)
    setPromoError(null)
    setPromoSuccess(null)
    try {
      const res = await fetch("/api/checkout/promo", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          code: promoCode.trim(),
          ko: koId,
          st: parcelNumber,
        }),
      })
      const data = (await res.json()) as { message?: string; error?: string }
      if (!res.ok) {
        setPromoError(data.error ?? "Promocijska koda ni veljavna.")

        return
      }
      setPromoSuccess(
        data.message ?? "Koda sprejeta: 100 % popust za testni dostop (0,00 €)"
      )
      router.refresh()
    } catch {
      setPromoError("Napaka pri preverjanju promocijske kode.")
    } finally {
      setPromoBusy(false)
    }
  }

  const handleCheckout = async () => {
    if (!activeOption) return
    setCheckoutBusy(true)
    setCheckoutError(null)
    setCheckoutResult(null)
    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          sku: activeOption.sku,
          paymentMethod,
          parcelEid,
        }),
      })
      const data = (await res.json()) as {
        orderId?: string
        paymentMethod?: string
        amountEur?: number
        taxClause?: string
        upn?: { reference: string; purpose: string; termDays: number }
        error?: string
      }
      if (!res.ok || !data.orderId) {
        setCheckoutError(data.error ?? "Naročila ni bilo mogoče ustvariti.")

        return
      }
      setCheckoutResult({
        orderId: data.orderId,
        paymentMethod: data.paymentMethod ?? paymentMethod,
        amountEur: data.amountEur ?? activeOption.price,
        taxClause: data.taxClause ?? NON_VAT_PRICE_LABEL,
        upn: data.upn,
      })
    } catch {
      setCheckoutError("Napaka pri povezavi s plačilnim sistemom.")
    } finally {
      setCheckoutBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Package Cards */}
      <section className="grid gap-4 sm:grid-cols-3">
        {unlockOptions.map((item) => {
          const selected = item.sku === selectedSku

          return (
            <div
              key={item.sku}
              className={`gp-price flex flex-col justify-between rounded-xl border p-5 transition ${
                selected
                  ? "border-[var(--gp-accent-strong)] bg-[var(--gp-surface)] ring-1 ring-[var(--gp-accent-strong)]"
                  : "border-[var(--gp-line)] bg-[var(--gp-surface)]"
              }`}
            >
              <div>
                <h2 className="text-lg font-bold text-[var(--gp-ink)]">
                  {item.title}
                </h2>
                <p className="gp-num mt-2 text-3xl font-bold text-[var(--gp-ink)]">
                  {formatEur(item.price)}
                </p>
                <p className="mt-3 text-sm text-[var(--gp-ink-muted)]">
                  {item.desc}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedSku(item.sku)
                }}
                className={`mt-5 inline-flex justify-center rounded-full px-4 py-2 text-sm font-semibold transition ${
                  selected
                    ? "bg-[var(--gp-accent-strong)] text-[var(--gp-accent-contrast)]"
                    : "border border-[var(--gp-line-control)] bg-[var(--gp-bg)] text-[var(--gp-ink)] hover:border-[var(--gp-accent)]"
                }`}
              >
                {selected ? "Izbrano" : "Izberite paket"}
              </button>
            </div>
          )
        })}
      </section>

      {/* Promo Code + Checkout Box */}
      <section className="grid gap-6 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 md:grid-cols-2">
        {/* Promo Code */}
        <form onSubmit={handleApplyPromo} className="space-y-3">
          <div className="flex items-center gap-2">
            <Tag
              className="h-4 w-4 text-[var(--gp-accent)]"
              aria-hidden="true"
            />
            <h3 className="text-base font-bold text-[var(--gp-ink)]">
              Promocijska koda za testni dostop
            </h3>
          </div>
          <p className="text-xs text-[var(--gp-ink-muted)]">
            Če ste prejeli vabilo za javno beto ali recenzentsko kodo (npr.{" "}
            <span className="font-mono font-semibold">PRIJATELJ100</span>), jo
            vnesite za takojšen brezplačni odklep.
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              value={promoCode}
              onChange={(e) => {
                setPromoCode(e.target.value)
              }}
              placeholder="Vnesite promocijsko kodo"
              aria-label="Promocijska koda"
              className="min-w-0 flex-1 rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm text-[var(--gp-ink)] outline-none focus:border-[var(--gp-accent)]"
            />
            <button
              type="submit"
              disabled={promoBusy || !promoCode.trim()}
              className="shrink-0 rounded-xl bg-[var(--gp-accent-strong)] px-4 py-2 text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)] disabled:opacity-50"
            >
              {promoBusy ? "Preverjam..." : "Uporabite kodo"}
            </button>
          </div>
          {promoError ? (
            <p className="text-xs font-medium text-[var(--gp-status-warn)]">
              {promoError}
            </p>
          ) : null}
          {promoSuccess ? (
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--gp-status-ok)]">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              {promoSuccess}
            </p>
          ) : null}
        </form>

        {/* Checkout */}
        <div className="space-y-3 border-t border-[var(--gp-line)] pt-4 md:border-t-0 md:border-l md:pt-0 md:pl-6">
          <h3 className="text-base font-bold text-[var(--gp-ink)]">
            Nakup paketa: {activeOption?.title}
          </h3>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setPaymentMethod("card")
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                paymentMethod === "card"
                  ? "border-[var(--gp-accent)] bg-[var(--gp-surface-muted)] text-[var(--gp-ink)]"
                  : "border-[var(--gp-line-control)] text-[var(--gp-ink-muted)]"
              }`}
            >
              <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
              Kartično plačilo (Stripe)
            </button>
            <button
              type="button"
              onClick={() => {
                setPaymentMethod("bank_transfer")
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                paymentMethod === "bank_transfer"
                  ? "border-[var(--gp-accent)] bg-[var(--gp-surface-muted)] text-[var(--gp-ink)]"
                  : "border-[var(--gp-line-control)] text-[var(--gp-ink-muted)]"
              }`}
            >
              <Landmark className="h-3.5 w-3.5" aria-hidden="true" />
              Nakazilo na TRR (Revolut Business SEPA)
            </button>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-[var(--gp-ink-muted)]">
              Skupaj za plačilo:
            </span>
            <span className="gp-num text-lg font-bold text-[var(--gp-ink)]">
              {formatEur(activeOption?.price ?? 19.9)}
            </span>
          </div>
          <p className="text-xs text-[var(--gp-ink-muted)]">
            {NON_VAT_PRICE_LABEL} Operater: ECO VIVO d.o.o.
          </p>
          <button
            type="button"
            disabled={checkoutBusy}
            onClick={() => {
              void handleCheckout()
            }}
            className="w-full rounded-full bg-[var(--gp-accent-strong)] px-4 py-2.5 text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)] disabled:opacity-50"
          >
            {checkoutBusy ? "Pripravljam naročilo..." : "Nadaljujte na plačilo"}
          </button>
          {checkoutError ? (
            <p className="text-xs font-medium text-[var(--gp-status-warn)]">
              {checkoutError}
            </p>
          ) : null}
          {checkoutResult ? (
            <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3 text-xs text-[var(--gp-ink)]">
              <p className="font-semibold">
                Naročilo ustvarjeno ({checkoutResult.orderId.slice(0, 8)})
              </p>
              {checkoutResult.upn ? (
                <p className="mt-1 text-[var(--gp-ink-muted)]">
                  Referenca UPN: {checkoutResult.upn.reference} · Rok:{" "}
                  {checkoutResult.upn.termDays} dni
                </p>
              ) : (
                <p className="mt-1 text-[var(--gp-ink-muted)]">
                  Pripravljeno za kartično plačilo (
                  {formatEur(checkoutResult.amountEur)}).
                </p>
              )}
            </div>
          ) : null}
        </div>
      </section>
    </div>
  )
}
