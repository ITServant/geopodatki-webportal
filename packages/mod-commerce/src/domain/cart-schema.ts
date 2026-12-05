import { z } from "zod"

export const PrimitiveMetadataValueSchema = z.union([
  z.string().max(200),
  z.number().finite(),
  z.boolean(),
  z.null(),
])

/** Keys are namespaced; `__proto__`, `constructor`, `prototype` cannot match the regex (no dot-less keys). */
export const NamespacedMetadataSchema = z
  .record(
    z
      .string()
      .regex(/^[a-z0-9_]+\.\w+$/)
      .max(64),
    PrimitiveMetadataValueSchema
  )
  .refine((r) => Object.keys(r).length <= 20, "too many metadata keys")
  .default({})

export const SelectedOptionSchema = z
  .object({
    groupKey: z.string().min(1),
    optionKey: z.string().min(1),
    label: z.string().min(1),
    priceDeltaCents: z.number().int(),
    quantity: z.number().int().min(1).max(20).default(1),
    taxCategoryOverride: z.string().min(1).optional(),
  })
  .strict()
export type SelectedOption = z.infer<typeof SelectedOptionSchema>

/** Resolved by the SERVER from the catalogue. Never accepted from the client at checkout. */
export const CartItemSchema = z
  .object({
    lineId: z.string().min(1),
    itemId: z.string().min(1),
    name: z.string().min(1),
    basePriceCents: z.number().int().nonnegative(),
    quantity: z.number().int().min(1).max(99),
    selected: z.array(SelectedOptionSchema).max(30).default([]),
    taxCategory: z.string().min(1),
    requiresPackaging: z.boolean().default(false),
    metadata: NamespacedMetadataSchema,
  })
  .strict()
  .superRefine((it, ctx) => {
    const unit =
      it.basePriceCents +
      it.selected.reduce((s, o) => s + o.priceDeltaCents * o.quantity, 0)
    if (unit < 0) {
      ctx.addIssue({
        code: "custom",
        message:
          "unit price must be >= 0 (negative option deltas cannot exceed base)",
      })
    }
  })
export type CartItem = z.infer<typeof CartItemSchema>

export function calculateItemUnitCents(it: CartItem): number {
  return (
    it.basePriceCents +
    it.selected.reduce((s, o) => s + o.priceDeltaCents * o.quantity, 0)
  )
}

export const CartStateSchema = z
  .object({
    schemaVersion: z.literal(2),
    cartVersion: z.number().int().nonnegative(),
    currency: z.string().length(3),
    country: z.string().length(2),
    items: z.array(CartItemSchema).max(100),
    updatedAt: z.iso.datetime({ offset: true }),
  })
  .strict()
export type CartState = z.infer<typeof CartStateSchema>
