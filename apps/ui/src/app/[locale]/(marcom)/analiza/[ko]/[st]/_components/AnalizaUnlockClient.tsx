"use client"

import { NON_VAT_PRICE_LABEL } from "@itservant/mod-ops"
import {
  Building2,
  CheckCircle2,
  CreditCard,
  Landmark,
  Tag,
} from "lucide-react"
import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"

import {
  CompanyAutocomplete,
  type CompanyCandidate,
} from "@/components/billing/CompanyAutocomplete"
import { formatEur } from "@/lib/format-si"

interface UnlockOption {
  sku: string
  title: string
  price: number
  desc: string
}

interface SavedCompany {
  companyId: string
  isDefault: boolean
  legalName: string
  taxNumber: string
  address: string | null
  postalCode: string | null
  city: string | null
}

export function AnalizaUnlockClient({
  koId,
  parcelNumber,
  parcelEid,
  unlockOptions,
  initialSku,
  existingSingleOrder,
}: {
  readonly koId: number
  readonly parcelNumber: string
  readonly parcelEid: string
  readonly unlockOptions: readonly UnlockOption[]
  readonly initialSku?: string | null
  readonly existingSingleOrder?: null | {
    orderId: string
    sku: "pdf_report" | "dxf_only"
    amountEur: number
  }
}) {
  const router = useRouter()
  const [selectedSku, setSelectedSku] = useState(
    initialSku && unlockOptions.some((o) => o.sku === initialSku)
      ? initialSku
      : (unlockOptions[2]?.sku ?? "bundle_pdf_dxf")
  )
  const [paymentMethod, setPaymentMethod] = useState<"card" | "bank_transfer">(
    "card"
  )
  const [billingMode, setBillingMode] = useState<"personal" | "company">(
    "personal"
  )
  const [savedCompanies, setSavedCompanies] = useState<SavedCompany[]>([])
  const [selectedCompanyId, setSelectedCompanyId] = useState<string | null>(
    null
  )
  const [buyerEmail, setBuyerEmail] = useState("")
  const [companyName, setCompanyName] = useState("")
  const [taxNumber, setTaxNumber] = useState("")
  const [companyAddress, setCompanyAddress] = useState("")
  const [companyPostalCode, setCompanyPostalCode] = useState("")
  const [companyCity, setCompanyCity] = useState("")
  const [saveCompanyToBook, setSaveCompanyToBook] = useState(true)
  const [zvpot1WaiverAccepted, setZvpot1WaiverAccepted] = useState(false)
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
    checkoutUrl?: string
    demoMode?: boolean
    message?: string
    upn?: { reference: string; purpose: string; termDays: number }
  }>(null)

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const res = await fetch("/api/account/companies")
        if (!res.ok) return
        const data = (await res.json()) as { companies?: SavedCompany[] }
        if (active && data.companies && data.companies.length > 0) {
          setSavedCompanies(data.companies)
        }
      } catch {
        // Ignore unauthenticated / network errors
      }
    })()

    return () => {
      active = false
    }
  }, [])

  const activeOption =
    unlockOptions.find((o) => o.sku === selectedSku) ?? unlockOptions[0]

  const isDeltaUpgradeEligible =
    Boolean(existingSingleOrder) && activeOption?.sku === "bundle_pdf_dxf"
  const effectivePrice =
    isDeltaUpgradeEligible && existingSingleOrder && activeOption
      ? Math.max(
          0,
          Number(
            (activeOption.price - existingSingleOrder.amountEur).toFixed(2)
          )
        )
      : (activeOption?.price ?? 19.9)

  const applyCompanyCandidate = (c: CompanyCandidate) => {
    setSelectedCompanyId(c.id ?? null)
    setCompanyName(c.name)
    setTaxNumber(c.isVatPayer ? `SI${c.taxId}` : c.taxId)
    setCompanyAddress(c.address ?? "")
    setCompanyPostalCode(c.postalCode ?? "")
    setCompanyCity(c.city ?? "")
  }

  const applySavedCompany = (c: SavedCompany) => {
    setSelectedCompanyId(c.companyId)
    setCompanyName(c.legalName)
    setTaxNumber(c.taxNumber)
    setCompanyAddress(c.address ?? "")
    setCompanyPostalCode(c.postalCode ?? "")
    setCompanyCity(c.city ?? "")
  }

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

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeOption) return
    if (!buyerEmail.trim() || !buyerEmail.includes("@")) {
      setCheckoutError(
        "Vnesite veljaven e-poštni naslov kupca za dostavo dokumentacije."
      )

      return
    }
    if (
      billingMode === "company" &&
      (!companyName.trim() || !taxNumber.trim())
    ) {
      setCheckoutError(
        "Za račun na podjetje vnesite naziv podjetja in davčno številko."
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
    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          sku: activeOption.sku,
          paymentMethod,
          billingMode,
          parcelEid,
          buyerEmail: buyerEmail.trim(),
          companyId:
            billingMode === "company"
              ? (selectedCompanyId ?? undefined)
              : undefined,
          companyName:
            billingMode === "company"
              ? companyName.trim() || undefined
              : undefined,
          taxNumber:
            billingMode === "company"
              ? taxNumber.trim() || undefined
              : undefined,
          companyAddress:
            billingMode === "company"
              ? companyAddress.trim() || undefined
              : undefined,
          companyPostalCode:
            billingMode === "company"
              ? companyPostalCode.trim() || undefined
              : undefined,
          companyCity:
            billingMode === "company"
              ? companyCity.trim() || undefined
              : undefined,
          saveCompanyToBook:
            billingMode === "company" ? saveCompanyToBook : false,
          zvpot1WaiverAccepted,
          upgradeFromOrderId: isDeltaUpgradeEligible
            ? existingSingleOrder?.orderId
            : undefined,
        }),
      })
      const data = (await res.json()) as {
        orderId?: string
        paymentMethod?: string
        amountEur?: number
        taxClause?: string
        checkoutUrl?: string
        demoMode?: boolean
        message?: string
        upn?: { reference: string; purpose: string; termDays: number }
        error?: string
      }
      if (!res.ok || !data.orderId) {
        setCheckoutError(data.error ?? "Naročila ni bilo mogoče ustvariti.")

        return
      }
      if (data.checkoutUrl) {
        window.location.assign(data.checkoutUrl)

        return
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
    } catch {
      setCheckoutError("Napaka pri povezavi s plačilnim sistemom.")
    } finally {
      setCheckoutBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Package Cards */}
      <section
        role="radiogroup"
        aria-label="Izbira paketa za analizo parcele"
        className="grid gap-4 sm:grid-cols-3"
      >
        {unlockOptions.map((item) => {
          const selected = item.sku === selectedSku

          return (
            <div
              key={item.sku}
              role="radio"
              aria-checked={selected}
              tabIndex={0}
              onClick={() => {
                setSelectedSku(item.sku)
              }}
              onKeyDown={(e) => {
                if (e.key !== "Enter" && e.key !== " ") return
                e.preventDefault()
                setSelectedSku(item.sku)
              }}
              className={`gp-price flex cursor-pointer flex-col justify-between rounded-xl border p-5 transition ${
                selected
                  ? "border-[var(--gp-accent-strong)] bg-[var(--gp-surface)] ring-2 ring-[var(--gp-accent-strong)]/25"
                  : "border-[var(--gp-line)] bg-[var(--gp-surface)] hover:border-[var(--gp-accent)]"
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
              <span
                className={`mt-5 inline-flex justify-center rounded-full px-4 py-2 text-sm font-semibold transition ${
                  selected
                    ? "bg-[var(--gp-accent-strong)] text-[var(--gp-accent-contrast)]"
                    : "border border-[var(--gp-line-control)] bg-[var(--gp-bg)] text-[var(--gp-ink)]"
                }`}
              >
                {selected ? "Izbrano" : "Izberite paket"}
              </span>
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
            Če ste prejeli vabilo za javno beto ali recenzentsko kodo, jo
            vnesite za takojšen brezplačni odklep.
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              value={promoCode}
              onChange={(e) => {
                setPromoCode(e.target.value)
              }}
              placeholder="npr. BETA-2026"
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
        <form
          onSubmit={(e) => {
            void handleCheckout(e)
          }}
          className="space-y-3 border-t border-[var(--gp-line)] pt-4 md:border-t-0 md:border-l md:pt-0 md:pl-6"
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
                E-poštni naslov kupca *
              </label>
              <input
                id="buyer-email"
                type="email"
                required
                value={buyerEmail}
                onChange={(e) => {
                  setBuyerEmail(e.target.value)
                }}
                placeholder="ime@podjetje.si"
                className="w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm text-[var(--gp-ink)] outline-none focus:border-[var(--gp-accent)]"
              />
            </div>

            <div className="space-y-2 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setBillingMode("personal")
                  }}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                    billingMode === "personal"
                      ? "border-[var(--gp-accent)] bg-[var(--gp-surface)] text-[var(--gp-ink)]"
                      : "border-[var(--gp-line-control)] text-[var(--gp-ink-muted)]"
                  }`}
                >
                  Osebno (fizična oseba)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBillingMode("company")
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                    billingMode === "company"
                      ? "border-[var(--gp-accent)] bg-[var(--gp-surface)] text-[var(--gp-ink)]"
                      : "border-[var(--gp-line-control)] text-[var(--gp-ink-muted)]"
                  }`}
                >
                  <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Na podjetje (B2B račun)
                </button>
              </div>

              {billingMode === "company" ? (
                <div className="space-y-2 pt-1">
                  <p className="text-xs text-[var(--gp-ink-muted)]">
                    Za posamezna naročila izdamo račun na podjetje. Za več
                    parcel hkrati izberite Projektno zalogo v Ceniku.
                  </p>
                  {savedCompanies.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {savedCompanies.map((sc) => (
                        <button
                          key={sc.companyId}
                          type="button"
                          onClick={() => {
                            applySavedCompany(sc)
                          }}
                          className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                            selectedCompanyId === sc.companyId
                              ? "border-[var(--gp-accent)] bg-[var(--gp-surface)] text-[var(--gp-ink)]"
                              : "border-[var(--gp-line-control)] text-[var(--gp-ink-muted)] hover:border-[var(--gp-accent)]"
                          }`}
                        >
                          {sc.legalName} ({sc.taxNumber})
                        </button>
                      ))}
                    </div>
                  ) : null}

                  <CompanyAutocomplete
                    onSelect={applyCompanyCandidate}
                    label="Poiščite podjetje po nazivu ali 8-mestni davčni številki"
                  />

                  <div className="grid gap-2 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="buyer-company"
                        className="mb-1 block text-xs font-medium text-[var(--gp-ink-muted)]"
                      >
                        Naziv podjetja *
                      </label>
                      <input
                        id="buyer-company"
                        type="text"
                        value={companyName}
                        onChange={(e) => {
                          setSelectedCompanyId(null)
                          setCompanyName(e.target.value)
                        }}
                        placeholder="npr. Geodezija d.o.o."
                        className="w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-3 py-2 text-sm text-[var(--gp-ink)] outline-none focus:border-[var(--gp-accent)]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="buyer-tax"
                        className="mb-1 block text-xs font-medium text-[var(--gp-ink-muted)]"
                      >
                        Davčna številka *
                      </label>
                      <input
                        id="buyer-tax"
                        type="text"
                        value={taxNumber}
                        onChange={(e) => {
                          setSelectedCompanyId(null)
                          setTaxNumber(e.target.value)
                        }}
                        placeholder="npr. SI12345678"
                        className="w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-3 py-2 text-sm text-[var(--gp-ink)] outline-none focus:border-[var(--gp-accent)]"
                      />
                    </div>
                  </div>

                  <div className="grid gap-2 sm:grid-cols-3">
                    <input
                      type="text"
                      value={companyAddress}
                      onChange={(e) => {
                        setCompanyAddress(e.target.value)
                      }}
                      placeholder="Ulica in hišna št."
                      aria-label="Naslov podjetja"
                      className="rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-3 py-1.5 text-xs text-[var(--gp-ink)] outline-none focus:border-[var(--gp-accent)] sm:col-span-2"
                    />
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="text"
                        value={companyPostalCode}
                        onChange={(e) => {
                          setCompanyPostalCode(e.target.value)
                        }}
                        placeholder="Pošta"
                        aria-label="Poštna številka"
                        className="rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-2.5 py-1.5 text-xs text-[var(--gp-ink)] outline-none focus:border-[var(--gp-accent)]"
                      />
                      <input
                        type="text"
                        value={companyCity}
                        onChange={(e) => {
                          setCompanyCity(e.target.value)
                        }}
                        placeholder="Kraj"
                        aria-label="Kraj"
                        className="rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-2.5 py-1.5 text-xs text-[var(--gp-ink)] outline-none focus:border-[var(--gp-accent)]"
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-[11px] text-[var(--gp-ink-muted)]">
                    <input
                      type="checkbox"
                      checked={saveCompanyToBook}
                      onChange={(e) => {
                        setSaveCompanyToBook(e.target.checked)
                      }}
                      className="h-3.5 w-3.5 rounded border-[var(--gp-line-control)] accent-[var(--gp-accent-strong)]"
                    />
                    <span>Shrani podjetje v moj račun za prihodnje nakupe</span>
                  </label>
                </div>
              ) : null}
            </div>
          </div>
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
              SEPA nakazilo na račun podjetja
            </button>
          </div>
          {isDeltaUpgradeEligible && existingSingleOrder ? (
            <div className="rounded-xl border border-[var(--gp-status-ok)]/40 bg-[var(--gp-bg)] px-3 py-2 text-xs text-[var(--gp-ink)]">
              7-dnevna nadgradnja na Celoten paket: odštejemo že plačani znesek
              ({formatEur(existingSingleOrder.amountEur)}), doplačate le razliko{" "}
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
              className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded border-[var(--gp-line-control)] accent-[var(--gp-accent-strong)]"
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
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <a
              href="/api/sample-pdf"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-[var(--gp-accent)] underline-offset-4 hover:underline"
            >
              Primer poročila (PDF)
            </a>
            <span className="text-[var(--gp-ink-muted)]">
              Parcela 1723/699 · Ljubljana Vič
            </span>
          </div>
          <button
            type="submit"
            disabled={checkoutBusy}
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
                  {checkoutResult.upn.termDays} dni · Prejemnik: ECO VIVO d.o.o.
                </p>
              ) : (
                <p className="mt-1 text-[var(--gp-ink-muted)]">
                  {checkoutResult.message ??
                    `Pripravljeno za kartično plačilo (${formatEur(checkoutResult.amountEur)}).`}
                </p>
              )}
            </div>
          ) : null}
        </form>
      </section>
    </div>
  )
}
