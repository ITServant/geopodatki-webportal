"use client"

import {
  CONSUMER_RATE_CARD,
  formatShortOrderId,
  NON_VAT_PRICE_LABEL,
} from "@itservant/mod-ops"
import {
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  Landmark,
  Tag,
} from "lucide-react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { useEffect, useState } from "react"

import { captureUmamiException, trackEvent } from "@/lib/analytics"
import { formatEur } from "@/lib/format-si"
import { trackUmamiEvent } from "@/lib/umami"

const REVOLUT_SEPA_EXPLAINER =
  "Prejemnik: ECO-VIVO d.o.o., Krakovska ulica 35, 1000 Ljubljana · Banka: Revolut Bank UAB (LT IBAN) · SEPA nakazilo v EUR brez dodatnih stroškov."

interface UnlockOption {
  sku: string
  title: string
  price: number
  desc: string
  highlights?: readonly string[]
  technicalDetails?: string
  disabled?: boolean
  unavailableReason?: string
  coverageNote?: string
}

type PromoDiscountType = "percent" | "fixed_eur" | "free_100"

function computePromoPrice(
  basePrice: number,
  promo: {
    discountType: PromoDiscountType
    discountValue: number
  }
): number {
  if (promo.discountType === "free_100") return 0
  if (promo.discountType === "percent") {
    const pct = Math.min(100, Math.max(0, promo.discountValue))

    return Math.max(0, Number((basePrice * (1 - pct / 100)).toFixed(2)))
  }

  return Math.max(
    0,
    Number((basePrice - Math.max(0, promo.discountValue)).toFixed(2))
  )
}

export function resolvePreferredSku(
  initialSku: string | null | undefined,
  unlockOptions: readonly UnlockOption[]
): string {
  const requested = initialSku
    ? unlockOptions.find((o) => o.sku === initialSku)
    : undefined
  if (requested && !requested.disabled) {
    return requested.sku
  }

  return (
    unlockOptions.find((o) => o.sku === "bundle_pdf_dxf" && !o.disabled)?.sku ??
    unlockOptions.find((o) => o.sku === "pdf_report" && !o.disabled)?.sku ??
    unlockOptions.find((o) => !o.disabled)?.sku ??
    "bundle_pdf_dxf"
  )
}

export function getVisibleMainUnlockOptions(
  unlockOptions: readonly UnlockOption[]
): UnlockOption[] {
  return unlockOptions.filter(
    (o) => o.sku !== "dxf_only" && !(o.sku === "bundle_deep_opn" && o.disabled)
  )
}

const BUNDLE_PDF_DXF_HIGHLIGHT_BADGE_SL =
  CONSUMER_RATE_CARD.find((item) => item.sku === "bundle_pdf_dxf")
    ?.highlightBadgeSl ?? null

export function AnalizaUnlockClient({
  koId,
  parcelNumber,
  parcelNumbers,
  parcelEid,
  unlockOptions,
  initialSku,
  existingSingleOrder,
}: {
  readonly koId: number
  readonly parcelNumber: string
  readonly parcelNumbers?: readonly string[]
  readonly parcelEid: string
  readonly unlockOptions: readonly UnlockOption[]
  readonly initialSku?: string | null
  readonly existingSingleOrder?: null | {
    orderId: string
    sku: "pdf_report" | "dxf_only" | "bundle_pdf_dxf"
    amountEur: number
  }
}) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const urlPromoCode = (
    searchParams.get("promo") ?? searchParams.get("promoCode")
  )?.trim()
  const [skuOverride, setSkuOverride] = useState<null | {
    forInitialSku: string | null | undefined
    sku: string
  }>(null)
  const preferredSku = resolvePreferredSku(initialSku, unlockOptions)
  const selectedSku =
    skuOverride !== null && skuOverride.forInitialSku === initialSku
      ? skuOverride.sku
      : preferredSku
  const setSelectedSku = (sku: string) => {
    setSkuOverride({ forInitialSku: initialSku, sku })
  }
  const [paymentMethod, setPaymentMethod] = useState<"card" | "bank_transfer">(
    "card"
  )
  const [buyerEmail, setBuyerEmail] = useState("")
  const [zvpot1WaiverAccepted, setZvpot1WaiverAccepted] = useState(false)
  const [promoOpen, setPromoOpen] = useState(Boolean(urlPromoCode))
  const [promoCode, setPromoCode] = useState(urlPromoCode ?? "")
  const [promoBusy, setPromoBusy] = useState(false)
  const [promoError, setPromoError] = useState<string | null>(null)
  const [promoSuccess, setPromoSuccess] = useState<string | null>(null)
  const [appliedCheckoutPromo, setAppliedCheckoutPromo] = useState<null | {
    code: string
    discountType: PromoDiscountType
    discountValue: number
  }>(null)

  const [checkoutBusy, setCheckoutBusy] = useState(false)
  const [checkoutError, setCheckoutError] = useState<string | null>(null)
  const [checkoutResult, setCheckoutResult] = useState<null | {
    orderId: string
    paymentMethod: string
    amountEur: number
    taxClause: string
    checkoutUrl?: string
    demoMode?: boolean
    message?: string
    upn?: { reference: string; purpose: string; termDays: number }
  }>(null)

  const activeOption =
    unlockOptions.find((o) => o.sku === selectedSku) ?? unlockOptions[0]

  useEffect(() => {
    trackUmamiEvent("analiza_view")
    const deepOpn = unlockOptions.find((o) => o.sku === "bundle_deep_opn")
    if (deepOpn) {
      if (deepOpn.disabled) {
        trackEvent({
          name: "deep_opn_ineligible",
          props: { reason: deepOpn.unavailableReason ?? "unknown" },
        })
      } else {
        trackEvent({ name: "opn_eligible", props: { ko: koId } })
      }
    }
  }, [koId, unlockOptions])

  const isDeltaUpgradeEligible = Boolean(
    existingSingleOrder &&
    ((activeOption?.sku === "bundle_pdf_dxf" &&
      (existingSingleOrder.sku === "pdf_report" ||
        existingSingleOrder.sku === "dxf_only")) ||
      (activeOption?.sku === "bundle_deep_opn" &&
        existingSingleOrder.sku === "bundle_pdf_dxf"))
  )
  const baseEffectivePrice =
    isDeltaUpgradeEligible && existingSingleOrder && activeOption
      ? Math.max(
          0,
          Number(
            (activeOption.price - existingSingleOrder.amountEur).toFixed(2)
          )
        )
      : (activeOption?.price ?? 19.9)

  const effectivePrice = appliedCheckoutPromo
    ? computePromoPrice(baseEffectivePrice, appliedCheckoutPromo)
    : baseEffectivePrice

  const requiresBuyerEmail =
    paymentMethod === "bank_transfer" || effectivePrice <= 0

  const handleApplyPromo = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!promoCode.trim()) return
    setPromoBusy(true)
    setPromoError(null)
    setPromoSuccess(null)
    try {
      const validateRes = await fetch("/api/promo/validate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          code: promoCode.trim(),
          sku: activeOption?.sku,
        }),
      })
      const valData = (await validateRes.json()) as {
        valid?: boolean
        code?: string
        discountType?: "percent" | "fixed_eur" | "free_100"
        discountValue?: number
        discountPct?: number
        error?: string
      }
      if (!validateRes.ok || !valData.valid || !valData.code) {
        setAppliedCheckoutPromo(null)
        setPromoError(valData.error ?? "Promocijska koda ni veljavna.")

        return
      }

      if (
        valData.discountType === "free_100" ||
        (valData.discountPct ?? 0) >= 100
      ) {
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
        setAppliedCheckoutPromo({
          code: valData.code,
          discountType: "free_100",
          discountValue: 100,
        })
        setPromoSuccess(
          data.message ??
            "Koda sprejeta: 100 % popust za promocijski dostop (0,00 €)"
        )
        trackUmamiEvent("promo_apply_result", {
          sku: activeOption?.sku ?? selectedSku,
          status: "applied",
        })
        router.refresh()

        return
      }

      const dType = valData.discountType ?? "percent"
      const dVal = Number(valData.discountValue ?? 0)
      setAppliedCheckoutPromo({
        code: valData.code,
        discountType: dType,
        discountValue: dVal,
      })
      trackUmamiEvent("promo_apply_result", {
        sku: activeOption?.sku ?? selectedSku,
        status: "applied",
      })
      setPromoSuccess(
        dType === "percent"
          ? `Koda ${valData.code} sprejeta: ${String(dVal)} % popust pri zaključku naročila.`
          : `Koda ${valData.code} sprejeta: ${formatEur(dVal)} popusta pri zaključku naročila.`
      )
    } catch (err) {
      setPromoError("Napaka pri preverjanju promocijske kode.")
      trackUmamiEvent("promo_apply_result", {
        sku: activeOption?.sku ?? selectedSku,
        status: "invalid",
      })
      captureUmamiException(err, "b2c_promo")
    } finally {
      setPromoBusy(false)
    }
  }

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeOption || activeOption.disabled) return
    const trimmedEmail = buyerEmail.trim()
    if (requiresBuyerEmail) {
      if (!trimmedEmail || !trimmedEmail.includes("@")) {
        setCheckoutError(
          effectivePrice <= 0
            ? "Za 100 % promocijsko kodo vnesite veljaven e-poštni naslov kupca za dostavo dostopa."
            : "Vnesite veljaven e-poštni naslov kupca za pošiljanje SEPA predračuna."
        )

        return
      }
    } else if (trimmedEmail && !trimmedEmail.includes("@")) {
      setCheckoutError(
        "Vnesite veljaven e-poštni naslov kupca ali pustite polje prazno (uporabimo e-pošto iz Stripe plačila)."
      )

      return
    }
    if (!zvpot1WaiverAccepted) {
      setCheckoutError(
        "Pred nakupom potrdite soglasje za takojšnji začetek dobave digitalne vsebine (135. člen ZVPot-1)."
      )

      return
    }
    setCheckoutBusy(true)
    setCheckoutError(null)
    setCheckoutResult(null)
    trackUmamiEvent("checkout_start", {
      sku: activeOption.sku,
      method: paymentMethod,
      flow: "b2c",
      is_upgrade: isDeltaUpgradeEligible,
    })
    try {
      const returnSearch = new URLSearchParams(window.location.search)
      returnSearch.delete("checkout")
      returnSearch.delete("order")
      returnSearch.delete("orderId")
      returnSearch.delete("token")
      returnSearch.delete("session_id")
      const cleanQs = returnSearch.toString()
      const returnPath = `${window.location.pathname}${cleanQs ? `?${cleanQs}` : ""}`

      const primaryParcelToken =
        parcelNumber
          .split(/[+,]/)
          .map((p) => p.trim())
          .find(Boolean) ?? parcelNumber.trim()
      const normalizedParcelNumbers =
        parcelNumbers && parcelNumbers.length > 0
          ? Array.from(
              new Set(
                parcelNumbers
                  .flatMap((p) => p.split(/[+,]/))
                  .map((p) => p.trim())
                  .filter(Boolean)
              )
            )
          : undefined

      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          sku: activeOption.sku,
          paymentMethod,
          billingMode: "personal",
          parcelEid,
          koId,
          parcelNumber: primaryParcelToken,
          parcelNumbers:
            normalizedParcelNumbers && normalizedParcelNumbers.length > 0
              ? normalizedParcelNumbers
              : undefined,
          buyerEmail: trimmedEmail || undefined,
          saveCompanyToBook: false,
          zvpot1WaiverAccepted,
          promoCode: appliedCheckoutPromo?.code ?? undefined,
          returnPath,
          upgradeFromOrderId: isDeltaUpgradeEligible
            ? existingSingleOrder?.orderId
            : undefined,
        }),
      })
      const data = (await res.json()) as {
        orderId?: string
        paymentMethod?: string
        paymentState?: string
        amountEur?: number
        taxClause?: string
        checkoutUrl?: string
        unlocked?: boolean
        demoMode?: boolean
        message?: string
        upn?: { reference: string; purpose: string; termDays: number }
        error?: string
      }
      if (!res.ok || !data.orderId) {
        setCheckoutError(data.error ?? "Naročila ni bilo mogoče ustvariti.")
        trackUmamiEvent("checkout_error", {
          sku: activeOption.sku,
          method: paymentMethod,
          error_code: `http_${String(res.status)}`,
        })

        return
      }
      if (data.checkoutUrl) {
        window.location.assign(data.checkoutUrl)

        return
      }
      if (data.unlocked || data.paymentState === "paid") {
        router.refresh()
      }
      setCheckoutResult({
        orderId: data.orderId,
        paymentMethod: data.paymentMethod ?? paymentMethod,
        amountEur: data.amountEur ?? activeOption.price,
        taxClause: data.taxClause ?? NON_VAT_PRICE_LABEL,
        demoMode: data.demoMode,
        message: data.message,
        upn: data.upn,
      })
    } catch (err) {
      setCheckoutError("Napaka pri povezavi s plačilnim sistemom.")
      trackUmamiEvent("checkout_error", {
        sku: activeOption.sku,
        method: paymentMethod,
        error_code: "network_error",
      })
      captureUmamiException(err, "b2c_checkout")
    } finally {
      setCheckoutBusy(false)
    }
  }

  const mainUnlockOptions = getVisibleMainUnlockOptions(unlockOptions)
  const dxfOption = unlockOptions.find((o) => o.sku === "dxf_only") ?? null
  const mainGridColsClass =
    mainUnlockOptions.length >= 3
      ? "sm:grid-cols-2 lg:grid-cols-3"
      : "sm:grid-cols-2"

  return (
    <div className="space-y-6">
      {/* Package Cards */}
      <section
        role="radiogroup"
        aria-label="Izbira paketa za analizo parcele"
        className={`grid gap-4 ${mainGridColsClass}`}
      >
        {mainUnlockOptions.map((item) => {
          const isDisabled = Boolean(item.disabled)
          const selected = !isDisabled && item.sku === selectedSku
          const isHighlightedBundle =
            item.sku === "bundle_pdf_dxf" &&
            !isDisabled &&
            Boolean(BUNDLE_PDF_DXF_HIGHLIGHT_BADGE_SL)
          const isRecommendedOpn = item.sku === "bundle_deep_opn" && !isDisabled

          return (
            <div
              key={item.sku}
              role="radio"
              aria-checked={selected}
              aria-disabled={isDisabled}
              tabIndex={isDisabled ? -1 : 0}
              onClick={() => {
                if (!isDisabled) setSelectedSku(item.sku)
              }}
              onKeyDown={(e) => {
                if (isDisabled) return
                if (e.key !== "Enter" && e.key !== " ") return
                e.preventDefault()
                setSelectedSku(item.sku)
              }}
              className={`gp-price flex flex-col justify-between rounded-xl border p-5 transition ${
                isDisabled
                  ? "cursor-not-allowed border-[var(--gp-line)] bg-[var(--gp-surface)] opacity-60"
                  : selected
                    ? "cursor-pointer border-[var(--gp-accent-strong)] bg-[var(--gp-surface)] ring-2 ring-[var(--gp-accent-strong)]/25"
                    : isHighlightedBundle || isRecommendedOpn
                      ? "gp-card-positive-accent cursor-pointer bg-[var(--gp-surface)] hover:border-[var(--gp-accent)]"
                      : "cursor-pointer border-[var(--gp-line)] bg-[var(--gp-surface)] hover:border-[var(--gp-accent)]"
              }`}
            >
              <div>
                {isHighlightedBundle ? (
                  <span className="gp-badge-positive-solid mb-2 inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
                    {BUNDLE_PDF_DXF_HIGHLIGHT_BADGE_SL}
                  </span>
                ) : isRecommendedOpn ? (
                  <span className="gp-badge-positive-solid mb-2 inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
                    OPN na voljo
                  </span>
                ) : null}
                <h2 className="text-lg font-bold text-[var(--gp-ink)]">
                  {item.title}
                </h2>
                <p className="gp-num mt-2 text-3xl font-bold text-[var(--gp-ink)]">
                  {formatEur(item.price)}
                </p>
                <p className="mt-3 text-sm text-[var(--gp-ink-muted)]">
                  {item.desc}
                </p>
                {item.highlights && item.highlights.length > 0 ? (
                  <ul className="mt-3 list-none space-y-1.5 text-xs text-[var(--gp-ink-muted)]">
                    {item.highlights.map((hl) => (
                      <li key={hl} className="flex items-start gap-2">
                        <Check
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--gp-positive-soft-fg)]"
                          aria-hidden="true"
                        />
                        <span>{hl}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {item.technicalDetails ? (
                  <details
                    onClick={(e) => e.stopPropagation()}
                    className="group mt-3 rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)] px-2.5 py-1.5 text-xs text-[var(--gp-ink-muted)]"
                  >
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-medium text-[var(--gp-ink)]">
                      <span>Tehnični viri in vsebina</span>
                      <ChevronDown
                        className="h-3.5 w-3.5 shrink-0 text-[var(--gp-ink-muted)] transition-transform group-open:rotate-180"
                        aria-hidden="true"
                      />
                    </summary>
                    <p className="mt-1.5 text-[11px] leading-relaxed">
                      {item.technicalDetails}
                    </p>
                  </details>
                ) : null}
                {isDisabled && item.unavailableReason ? (
                  <p className="mt-2 rounded-lg border border-[var(--gp-status-warn)]/40 bg-[var(--gp-surface-muted)] px-2.5 py-1.5 text-xs text-[var(--gp-ink)]">
                    {item.unavailableReason}
                  </p>
                ) : null}
                {!isDisabled && item.coverageNote ? (
                  <p className="mt-2 rounded-lg border border-[var(--gp-line-control)] bg-[var(--gp-surface-muted)] px-2.5 py-1.5 text-xs text-[var(--gp-ink)]">
                    {item.coverageNote}
                  </p>
                ) : null}
              </div>
              <span
                className={`mt-5 inline-flex justify-center rounded-full px-4 py-2 text-sm font-semibold transition ${
                  isDisabled
                    ? "border border-[var(--gp-line)] bg-[var(--gp-bg)] text-[var(--gp-ink-muted)]"
                    : selected
                      ? "bg-[var(--gp-accent-strong)] text-[var(--gp-accent-contrast)]"
                      : "border border-[var(--gp-line-control)] bg-[var(--gp-bg)] text-[var(--gp-ink)]"
                }`}
              >
                {isDisabled
                  ? "Ni na voljo za to parcelo"
                  : selected
                    ? "Izbrano"
                    : "Izberite paket"}
              </span>
            </div>
          )
        })}
      </section>

      {/* Checkout Box (B2C single-parcel retail) with collapsed promo toggle */}
      <section className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6">
        <form
          noValidate
          onSubmit={(e) => {
            void handleCheckout(e)
          }}
          className="umami-block space-y-3"
        >
          <h3 className="text-base font-bold text-[var(--gp-ink)]">
            Nakup paketa: {activeOption?.title}
          </h3>
          <div className="space-y-2">
            <div>
              <label
                htmlFor="buyer-email"
                className="mb-1 block text-xs font-semibold text-[var(--gp-ink)]"
              >
                {requiresBuyerEmail
                  ? "E-poštni naslov kupca *"
                  : "E-poštni naslov kupca (neobvezno)"}
              </label>
              <input
                id="buyer-email"
                type="email"
                required={requiresBuyerEmail}
                value={buyerEmail}
                onChange={(e) => {
                  setBuyerEmail(e.target.value)
                }}
                placeholder={
                  requiresBuyerEmail
                    ? "ime@primer.si"
                    : "ime@primer.si (sicer iz Apple Pay / Google Pay / Stripe)"
                }
                className="w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm text-[var(--gp-ink)] outline-none focus:border-[var(--gp-accent)]"
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setPaymentMethod("card")
                trackEvent({
                  name: "payment_method_selected",
                  props: { method: "card" },
                })
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                paymentMethod === "card"
                  ? "border-[var(--gp-accent)] bg-[var(--gp-surface-muted)] text-[var(--gp-ink)]"
                  : "border-[var(--gp-line-control)] text-[var(--gp-ink-muted)]"
              }`}
            >
              <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
              Apple Pay · Google Pay · Visa / Mastercard
            </button>
            <button
              type="button"
              onClick={() => {
                setPaymentMethod("bank_transfer")
                trackEvent({
                  name: "payment_method_selected",
                  props: { method: "bank_transfer" },
                })
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                paymentMethod === "bank_transfer"
                  ? "border-[var(--gp-accent)] bg-[var(--gp-surface-muted)] text-[var(--gp-ink)]"
                  : "border-[var(--gp-line-control)] text-[var(--gp-ink-muted)]"
              }`}
            >
              <Landmark className="h-3.5 w-3.5" aria-hidden="true" />
              SEPA nakazilo na račun podjetja
            </button>
          </div>
          <p className="text-[11px] leading-relaxed text-[var(--gp-ink-muted)]">
            {paymentMethod === "card"
              ? "Takojšnje plačilo prek Stripe (Apple Pay, Google Pay, Visa, Mastercard): takojšen odklep poročila in CAD datotek."
              : "SEPA nakazilo na račun podjetja: po oddaji prejmete predračun s QR kodo za plačilo; dostop se odklene po knjiženju plačila."}
          </p>
          {isDeltaUpgradeEligible && existingSingleOrder ? (
            <div className="rounded-xl border border-[var(--gp-status-ok)]/40 bg-[var(--gp-bg)] px-3 py-2 text-xs text-[var(--gp-ink)]">
              7-dnevna nadgradnja na{" "}
              {activeOption?.sku === "bundle_deep_opn"
                ? "Celoten paket z globinskim OPN"
                : "Celoten paket"}
              : odštejemo že plačani znesek (
              {formatEur(existingSingleOrder.amountEur)}), doplačate le razliko{" "}
              <span className="gp-num font-bold">
                {formatEur(effectivePrice)}
              </span>
              .
            </div>
          ) : null}
          <div className="flex items-center justify-between text-sm">
            <span className="text-[var(--gp-ink-muted)]">
              Skupaj za plačilo:
            </span>
            <span className="gp-num text-lg font-bold text-[var(--gp-ink)]">
              {formatEur(effectivePrice)}
            </span>
          </div>
          <label className="flex items-start gap-2 text-[11px] leading-snug text-[var(--gp-ink-muted)]">
            <input
              type="checkbox"
              required
              checked={zvpot1WaiverAccepted}
              onChange={(e) => {
                setZvpot1WaiverAccepted(e.target.checked)
              }}
              className="mt-0.5 h-4 w-4 shrink-0"
            />
            <span>
              Strinjam se s takojšnjim začetkom dobave digitalne vsebine in se
              zavedam, da s tem izgubim pravico do odstopa od pogodbe (135. člen
              ZVPot-1).
            </span>
          </label>
          <p className="text-xs text-[var(--gp-ink-muted)]">
            {NON_VAT_PRICE_LABEL} Operater: ECO-VIVO d.o.o.
          </p>
          <p className="text-[11px] leading-snug text-[var(--gp-ink-muted)]">
            Poročilo združuje trenutno razpoložljive podatke iz uradnih evidenc;
            za manjkajoče ali neposodobljene podatke v javnih registrih ne
            odgovarjamo. Če pri izdelavi poročila pride do tehnične napake, ga
            brezplačno ponovno izdelamo.
          </p>
          {activeOption?.sku === "bundle_pdf_dxf" ? (
            <p className="text-[11px] leading-snug text-[var(--gp-ink-muted)]">
              Preverjate več parcel?{" "}
              <Link
                href="/cenik?tab=zasebniki"
                className="font-semibold text-[var(--gp-accent)] underline-offset-4 hover:underline"
              >
                Paketi 5 ali 10 vpogledov znižajo ceno na parcelo.
              </Link>
            </p>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <a
              href="/api/sample-pdf"
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                trackUmamiEvent("free_report_download", {
                  source: "analiza",
                  type: "sample_pdf",
                })
              }}
              className="font-semibold text-[var(--gp-accent)] underline-offset-4 hover:underline"
            >
              Primer poročila (PDF)
            </a>
            <span className="text-[var(--gp-ink-muted)]">
              Parcela {parcelNumber} · k.o. {String(koId)}
            </span>
          </div>
          <button
            type="submit"
            disabled={checkoutBusy}
            className="w-full rounded-full bg-[var(--gp-accent-strong)] px-4 py-2.5 text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)] disabled:opacity-50"
          >
            {checkoutBusy
              ? "Pripravljam naročilo..."
              : paymentMethod === "bank_transfer"
                ? "Izdajte SEPA predračun →"
                : "Takojšnje plačilo · Apple Pay, Google Pay, kartica →"}
          </button>
          {checkoutError ? (
            <p
              role="alert"
              className="w-full rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-center text-xs font-medium text-[var(--gp-status-warn)]"
            >
              {checkoutError}
            </p>
          ) : null}
          {checkoutResult ? (
            <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3 text-xs text-[var(--gp-ink)]">
              <p className="font-semibold">
                Naročilo ustvarjeno (
                {formatShortOrderId(checkoutResult.orderId)})
              </p>
              {checkoutResult.upn ? (
                <div className="mt-1 space-y-1 text-[var(--gp-ink-muted)]">
                  <p>
                    Sklic: {checkoutResult.upn.reference} · Rok plačila:{" "}
                    {checkoutResult.upn.termDays} dni
                  </p>
                  <p className="text-[11px] leading-snug">
                    {REVOLUT_SEPA_EXPLAINER}
                  </p>
                </div>
              ) : (
                <p className="mt-1 text-[var(--gp-ink-muted)]">
                  {checkoutResult.message ??
                    `Pripravljeno za kartično plačilo (${formatEur(checkoutResult.amountEur)}).`}
                </p>
              )}
            </div>
          ) : null}
        </form>

        {/* Collapsed Promo Code Toggle */}
        <div className="mt-4 border-t border-[var(--gp-line)] pt-3">
          {!promoOpen && !promoSuccess && !appliedCheckoutPromo ? (
            <button
              type="button"
              aria-expanded={false}
              onClick={() => {
                setPromoOpen(true)
                trackUmamiEvent("analiza_promo_expand", {
                  sku: activeOption?.sku ?? selectedSku,
                })
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--gp-ink-muted)] underline-offset-4 transition hover:text-[var(--gp-accent)] hover:underline"
            >
              <Tag className="h-3.5 w-3.5" aria-hidden="true" />
              Imate promocijsko kodo?
            </button>
          ) : (
            <form onSubmit={handleApplyPromo} className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Tag
                    className="h-3.5 w-3.5 text-[var(--gp-accent)]"
                    aria-hidden="true"
                  />
                  <span className="text-xs font-semibold text-[var(--gp-ink)]">
                    Promocijska koda
                  </span>
                </div>
                {!promoSuccess && !appliedCheckoutPromo ? (
                  <button
                    type="button"
                    onClick={() => {
                      setPromoOpen(false)
                    }}
                    className="text-[11px] text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
                  >
                    Skrij
                  </button>
                ) : null}
              </div>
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
          )}
        </div>
      </section>

      {/* Standalone CAD option placed below checkout so it never mimics active checkout summary */}
      {dxfOption ? (
        <div
          role="radio"
          aria-checked={dxfOption.sku === selectedSku}
          tabIndex={0}
          onClick={() => {
            setSelectedSku(dxfOption.sku)
          }}
          onKeyDown={(e) => {
            if (e.key !== "Enter" && e.key !== " ") return
            e.preventDefault()
            setSelectedSku(dxfOption.sku)
          }}
          className={`gp-price flex cursor-pointer flex-col justify-between gap-4 rounded-xl border p-4 transition sm:flex-row sm:items-center ${
            dxfOption.sku === selectedSku
              ? "border-[var(--gp-accent-strong)] bg-[var(--gp-surface)] ring-2 ring-[var(--gp-accent-strong)]/25"
              : "border-[var(--gp-line)] bg-[var(--gp-surface)] hover:border-[var(--gp-accent)]"
          }`}
        >
          <div className="space-y-1">
            <p className="font-mono text-[11px] font-semibold tracking-wide text-[var(--gp-ink-muted)] uppercase">
              Samostojni CAD paket · Za projektante in geodete
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-[var(--gp-ink)]">
                {dxfOption.title}
              </h2>
              <span className="gp-num text-lg font-bold text-[var(--gp-ink)]">
                {formatEur(dxfOption.price)}
              </span>
            </div>
            <p className="text-xs text-[var(--gp-ink-muted)]">
              {dxfOption.desc}
            </p>
          </div>
          <span
            className={`inline-flex shrink-0 justify-center rounded-full px-4 py-2 text-sm font-semibold transition ${
              dxfOption.sku === selectedSku
                ? "bg-[var(--gp-accent-strong)] text-[var(--gp-accent-contrast)]"
                : "border border-[var(--gp-line-control)] bg-[var(--gp-bg)] text-[var(--gp-ink)]"
            }`}
          >
            {dxfOption.sku === selectedSku ? "Izbrano" : "Izberite paket"}
          </span>
        </div>
      ) : null}

      {/* B2B Callout Card */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] px-6 py-4">
        <div className="flex items-start gap-3">
          <Building2
            className="mt-0.5 h-5 w-5 shrink-0 text-[var(--gp-accent)]"
            aria-hidden="true"
          />
          <p className="text-sm text-[var(--gp-ink)]">
            <span className="font-semibold">
              Kupujete za podjetje, arhitekturni biro ali agencijo?
            </span>{" "}
            <span className="text-[var(--gp-ink-muted)]">
              Račune na podjetje, SEPA plačila in paketne popuste uredite z B2B
              paketom.
            </span>
          </p>
        </div>
        <Link
          href="/cenik?tab=podjetja"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-4 py-2 text-xs font-semibold text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)] hover:text-[var(--gp-accent)]"
        >
          B2B paketi za podjetja
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </section>
    </div>
  )
}
