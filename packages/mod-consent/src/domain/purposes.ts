/**
 * Helper to define type-safe consent purpose sets and validators.
 */
export function defineConsentPurposes<
  const R extends readonly string[],
  const O extends readonly string[] = readonly [],
>(required: R, optional: O = [] as unknown as O) {
  const all = [...required, ...optional] as const

  return {
    all,
    required,
    optional,
    isPurpose: (val: string): val is R[number] | O[number] =>
      (all as readonly string[]).includes(val),
    isRequired: (val: string): val is R[number] =>
      (required as readonly string[]).includes(val),
  }
}
