import { calculateItemUnitCents, type CartItem } from "./cart-schema.js"
import {
  allocateProRata,
  assertCents,
  divRoundHalfAwayFromZero,
} from "./money.js"
import {
  type Adjustment,
  type Component,
  type DiscountOutcome,
  type PricingBreakdown,
  PricingBreakdownSchema,
  PricingInvariantError,
  TaxConfigurationError,
  type TaxRateTable,
  type VatBucket,
} from "./pricing-schema.js"

const MAX_LINES = 200

function sum(xs: readonly number[]): number {
  return xs.reduce((a, b) => a + b, 0)
}

function byStr(a: string, b: string): number {
  return a.localeCompare(b)
}

export interface PricingInput {
  items: readonly CartItem[]
  adjustments: readonly Adjustment[]
  taxTable: TaxRateTable
  pricingMode: "gross" | "net"
  currency: string
  priceListId: string
  configEpoch: number
}

interface IntermediateLine {
  lineId: string
  taxCategory: string
  basis: number
  discount: number
}

interface IntermediateFee {
  adj: Adjustment
  amount: number
}

type InternalComp = {
  kind: "line" | "adjustment"
  ref: string
  cat: string
  basis: number
}

function resolveTaxRate(taxTable: TaxRateTable, cat: string): number {
  const bp = taxTable.ratesBasisPoints[cat]
  if (bp === undefined) {
    throw new TaxConfigurationError(cat, taxTable.country, taxTable.version)
  }

  return bp
}

function validateInput(p: PricingInput): {
  items: CartItem[]
  adjs: Adjustment[]
} {
  const { taxTable } = p
  if (p.items.length === 0 || p.items.length > MAX_LINES) {
    throw new RangeError("line count out of range")
  }
  if (resolveTaxRate(taxTable, taxTable.exemptCategory) !== 0) {
    throw new PricingInvariantError("exemptCategory must be 0 bp")
  }
  resolveTaxRate(taxTable, taxTable.ancillaryFallbackCategory)

  const items = [...p.items].sort((a, b) => byStr(a.lineId, b.lineId))
  for (let i = 1; i < items.length; i++) {
    if (items[i]!.lineId === items[i - 1]!.lineId) {
      throw new PricingInvariantError("duplicate lineId")
    }
  }

  const adjs = [...p.adjustments].sort(
    (a, b) => a.priority - b.priority || byStr(a.id, b.id)
  )
  const lineIds = new Set(items.map((i) => i.lineId))
  for (const a of adjs) {
    for (const id of a.appliesToLineIds) {
      if (!lineIds.has(id)) {
        throw new PricingInvariantError(
          `adjustment ${a.id} targets unknown line ${id}`
        )
      }
    }
  }

  return { items, adjs }
}

function processLineDiscounts(
  lines: IntermediateLine[],
  adjs: readonly Adjustment[],
  outcomes: Map<string, { requested: number; applied: number }>
): void {
  for (const a of adjs) {
    if (a.kind !== "discount" || a.target !== "lines") {
      continue
    }
    const eligible = a.appliesToLineIds.length
      ? lines.filter((l) => a.appliesToLineIds.includes(l.lineId))
      : lines
    const shares = allocateProRata(
      a.amountCents,
      eligible.map((l) => l.basis - l.discount),
      { cap: true }
    )
    for (const [i, element] of eligible.entries()) {
      element!.discount += shares[i]!
    }
    outcomes.set(a.id, { requested: a.amountCents, applied: sum(shares) })
  }
}

function processFeeDiscounts(
  fees: IntermediateFee[],
  adjs: readonly Adjustment[],
  outcomes: Map<string, { requested: number; applied: number }>
): void {
  for (const a of adjs) {
    if (a.kind !== "discount" || a.target !== "fees") {
      continue
    }
    const eligible = a.appliesToAdjustmentIds.length
      ? fees.filter((f) => a.appliesToAdjustmentIds.includes(f.adj.id))
      : fees
    const shares = allocateProRata(
      a.amountCents,
      eligible.map((f) => f.amount),
      { cap: true }
    )
    for (const [i, element] of eligible.entries()) {
      element!.amount -= shares[i]!
    }
    outcomes.set(a.id, { requested: a.amountCents, applied: sum(shares) })
  }
}

function appendFeeComponent(
  comps: InternalComp[],
  adj: Adjustment,
  amount: number,
  taxTable: TaxRateTable,
  principalCats: readonly string[],
  weights: readonly number[]
): void {
  if (adj.taxAllocation === "non_taxable") {
    comps.push({
      kind: "adjustment",
      ref: adj.id,
      cat: taxTable.exemptCategory,
      basis: amount,
    })

    return
  }
  if (adj.taxAllocation === "fixed_rate") {
    comps.push({
      kind: "adjustment",
      ref: adj.id,
      cat: adj.taxCategory!,
      basis: amount,
    })

    return
  }

  if (sum(weights) === 0) {
    comps.push({
      kind: "adjustment",
      ref: adj.id,
      cat: taxTable.ancillaryFallbackCategory,
      basis: amount,
    })

    return
  }

  const shares = allocateProRata(amount, weights, { cap: false })
  for (const [i, share] of shares.entries()) {
    if (share > 0) {
      comps.push({
        kind: "adjustment",
        ref: adj.id,
        cat: principalCats[i]!,
        basis: share,
      })
    }
  }
}

function buildComponents(
  lines: readonly IntermediateLine[],
  fees: readonly IntermediateFee[],
  taxTable: TaxRateTable
): InternalComp[] {
  const comps: InternalComp[] = lines.map((l) => ({
    kind: "line",
    ref: l.lineId,
    cat: l.taxCategory,
    basis: l.basis - l.discount,
  }))

  const principal = new Map<string, number>()
  for (const c of comps) {
    principal.set(c.cat, (principal.get(c.cat) ?? 0) + c.basis)
  }
  const principalCats = Array.from(principal.keys()).sort(byStr)
  const weights = principalCats.map((c) => principal.get(c)!)

  for (const { adj, amount } of fees) {
    appendFeeComponent(comps, adj, amount, taxTable, principalCats, weights)
  }

  return comps
}

function computeVatBuckets(
  comps: readonly InternalComp[],
  taxTable: TaxRateTable,
  pricingMode: "gross" | "net",
  cats: readonly string[]
): VatBucket[] {
  return cats.map((cat) => {
    const rateBp = resolveTaxRate(taxTable, cat)
    const basis = sum(comps.filter((c) => c.cat === cat).map((c) => c.basis))
    if (pricingMode === "gross") {
      const net = divRoundHalfAwayFromZero(basis * 10_000, 10_000 + rateBp)

      return {
        taxCategory: cat,
        rateBasisPoints: rateBp,
        netCents: net,
        vatCents: basis - net,
        grossCents: basis,
      }
    }
    const vat = divRoundHalfAwayFromZero(basis * rateBp, 10_000)

    return {
      taxCategory: cat,
      rateBasisPoints: rateBp,
      netCents: basis,
      vatCents: vat,
      grossCents: basis + vat,
    }
  })
}

function allocateBucketComponents(
  comps: readonly InternalComp[],
  buckets: readonly VatBucket[],
  cats: readonly string[]
): Component[] {
  return cats.flatMap((cat, bi) => {
    const cs = comps.filter((c) => c.cat === cat)
    const weights = cs.map((c) => c.basis)
    const net = allocateProRata(buckets[bi]!.netCents, weights, { cap: false })
    const vat = allocateProRata(buckets[bi]!.vatCents, weights, { cap: false })

    return cs.map((c, i) => ({
      kind: c.kind,
      ref: c.ref,
      taxCategory: cat,
      basisCents: c.basis,
      netCents: net[i]!,
      vatCents: vat[i]!,
      grossCents: net[i]! + vat[i]!,
    }))
  })
}

function failInvariant(m: string): never {
  throw new PricingInvariantError(m)
}

function assertInvariants(b: PricingBreakdown): void {
  if (b.totalGrossCents !== b.totalNetCents + b.totalVatCents) {
    failInvariant("I1/I2 totals")
  }
  for (const k of ["netCents", "vatCents", "grossCents"] as const) {
    if (
      sum(b.components.map((c) => c[k])) !== sum(b.vatBuckets.map((x) => x[k]))
    ) {
      failInvariant(`I3 components.${k}`)
    }
  }
  for (const d of b.discounts) {
    if (d.appliedCents + d.unappliedCents !== d.requestedCents) {
      failInvariant("I4")
    }
  }
  if (
    b.pricingMode === "gross" &&
    b.totalGrossCents !==
      b.subtotalBasisCents - b.appliedDiscountCents + b.feesBasisCents
  ) {
    failInvariant("I5")
  }
}

export function calculateCartPricing(p: PricingInput): PricingBreakdown {
  const { taxTable, pricingMode } = p
  const { items, adjs } = validateInput(p)

  // 1. Line basis
  const lines: IntermediateLine[] = items.map((it) => {
    const unit = calculateItemUnitCents(it)
    const listed = unit * it.quantity
    assertCents(listed, `line ${it.lineId}`)
    resolveTaxRate(taxTable, it.taxCategory)

    return {
      lineId: it.lineId,
      taxCategory: it.taxCategory,
      basis: listed,
      discount: 0,
    }
  })

  // 2. Line discounts
  const outcomes = new Map<string, { requested: number; applied: number }>()
  processLineDiscounts(lines, adjs, outcomes)

  // 3. Fees & Fee discounts
  const rawFees = adjs.filter((a) => a.kind !== "discount")
  const initialFeesBasis = sum(rawFees.map((a) => a.amountCents))
  const fees: IntermediateFee[] = rawFees.map((a) => ({
    adj: a,
    amount: a.amountCents,
  }))
  processFeeDiscounts(fees, adjs, outcomes)

  // 4. Components
  const comps = buildComponents(lines, fees, taxTable)

  // 5. VAT per bucket
  const cats = [...new Set(comps.map((c) => c.cat))].sort(byStr)
  const buckets = computeVatBuckets(comps, taxTable, pricingMode, cats)

  // 6. Allocate bucket totals back to components
  const components = allocateBucketComponents(comps, buckets, cats)

  const discounts: DiscountOutcome[] = Array.from(outcomes, ([id, o]) => ({
    id,
    requestedCents: o.requested,
    appliedCents: o.applied,
    unappliedCents: o.requested - o.applied,
  }))

  const totalGross = sum(buckets.map((b) => b.grossCents))
  const out = PricingBreakdownSchema.parse({
    schemaVersion: 2,
    configEpoch: p.configEpoch,
    currency: p.currency,
    country: taxTable.country,
    priceListId: p.priceListId,
    pricingMode,
    rateTableVersion: taxTable.version,
    roundingPolicy: "half_away_from_zero",
    vatRounding: "per_rate_bucket",
    components,
    vatBuckets: buckets,
    discounts,
    subtotalBasisCents: sum(lines.map((l) => l.basis)),
    appliedDiscountCents: sum(discounts.map((d) => d.appliedCents)),
    feesBasisCents: initialFeesBasis,
    totalNetCents: sum(buckets.map((b) => b.netCents)),
    totalVatCents: sum(buckets.map((b) => b.vatCents)),
    totalGrossCents: totalGross,
    paymentRequirement: totalGross === 0 ? "none" : "required",
  })

  assertInvariants(out)

  return out
}
