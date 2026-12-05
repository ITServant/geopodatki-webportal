export type DomainError = {
  readonly message: string
  readonly code?: string
  readonly details?: unknown
}

/**
 * A typed outcome. The domain never throws for expected failures — it returns `Result`.
 * This keeps every failure exhaustively switchable and keeps transport layers
 * (Server Actions / workers / CLI) able to map it to a status.
 */
export type Result<T, E = DomainError> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E }

export function ok<T>(value: T): { readonly ok: true; readonly value: T } {
  return { ok: true, value }
}

export function err<E = DomainError>(
  error: E
): { readonly ok: false; readonly error: E } {
  return { ok: false, error }
}

export function isOk<T, E>(
  result: Result<T, E>
): result is { readonly ok: true; readonly value: T } {
  return result.ok
}

export function isErr<T, E>(
  result: Result<T, E>
): result is { readonly ok: false; readonly error: E } {
  return !result.ok
}

/** Map the success value, passing any error through unchanged. */
export function mapResult<T, U, E>(
  result: Result<T, E>,
  fn: (value: T) => U
): Result<U, E> {
  return result.ok ? ok(fn(result.value)) : result
}

/** Unwrap or fall back to a default. */
export function unwrapOr<T, E>(result: Result<T, E>, fallback: T): T {
  return result.ok ? result.value : fallback
}

/** Collect an array of Results into a Result of an array (fail-fast). */
export function all<T, E>(results: readonly Result<T, E>[]): Result<T[], E> {
  const values: T[] = []
  for (const result of results) {
    if (!result.ok) {
      return result
    }
    values.push(result.value)
  }

  return ok(values)
}
