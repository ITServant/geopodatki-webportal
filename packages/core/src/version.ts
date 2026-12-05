/**
 * Single-instance Core Handshake & Global Symbol Registry (P0-014 / F25 / Gate S12)
 *
 * Requirements:
 * 1. CORE_API_VERSION is declared and exported.
 * 2. Cross-realm branded errors and symbols live on Symbol.for("@repo/core/*").
 * 3. Runtime handshake assertCompatibleCoreVersion(callerModule, range) fails fast
 *    if major version mismatch or duplicate conflicting instance is detected.
 * 4. Tracks active core instance in globalThis[Symbol.for("@repo/core/instance")].
 */

export const CORE_API_VERSION = "2.1.0"
export const CORE_INSTANCE_KEY = Symbol.for("@repo/core/instance")

export class CoreVersionError extends Error {
  readonly kind = "CoreVersionError" as const
  readonly callerModule: string
  readonly requiredRange: string
  readonly activeVersion: string

  constructor(
    callerModule: string,
    requiredRange: string,
    activeVersion: string
  ) {
    super(
      `[core-handshake] Module '${callerModule}' requires core version '${requiredRange}', but active core is '${activeVersion}'.`
    )
    this.callerModule = callerModule
    this.requiredRange = requiredRange
    this.activeVersion = activeVersion
  }
}

export class DuplicateCoreInstanceError extends Error {
  readonly kind = "DuplicateCoreInstanceError" as const

  constructor(existingVersion: string, attemptedVersion: string) {
    super(
      `[core-handshake] Duplicate conflicting @repo/core instance detected in runtime: existing '${existingVersion}', attempted '${attemptedVersion}'. Only exactly one instance is permitted.`
    )
  }
}

export interface CoreRegistration {
  version: string
  registeredAt: Date
  registries: Map<string, unknown>
}

export function registerCoreInstance(
  version: string = CORE_API_VERSION
): CoreRegistration {
  const globalObj = globalThis as typeof globalThis &
    Record<symbol, CoreRegistration | undefined>

  const existing = globalObj[CORE_INSTANCE_KEY]
  if (existing !== undefined) {
    if (existing.version !== version) {
      throw new DuplicateCoreInstanceError(existing.version, version)
    }

    return existing
  }

  const registration: CoreRegistration = {
    version,
    registeredAt: new Date(),
    registries: new Map(),
  }

  globalObj[CORE_INSTANCE_KEY] = registration

  return registration
}

export function assertCompatibleCoreVersion(
  callerModule: string,
  requiredMajor: number
): void {
  registerCoreInstance()
  const [activeMajorStr] = CORE_API_VERSION.split(".")
  const activeMajor = Number(activeMajorStr ?? "0")

  if (activeMajor !== requiredMajor) {
    throw new CoreVersionError(
      callerModule,
      `^${requiredMajor}.0.0`,
      CORE_API_VERSION
    )
  }
}

export function getSharedRegistry<T>(
  registryName: string,
  initFactory: () => T
): T {
  registerCoreInstance()
  const sym = Symbol.for(`@repo/core/registry/${registryName}`)
  const globalObj = globalThis as typeof globalThis & Record<symbol, unknown>

  if (globalObj[sym] === undefined) {
    globalObj[sym] = initFactory()
  }

  return globalObj[sym] as T
}
