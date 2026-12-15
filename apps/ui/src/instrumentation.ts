import * as Sentry from "@sentry/nextjs"

import { initializeTelemetry } from "@/lib/telemetry"

export async function register() {
  const runtime = process.env.NEXT_RUNTIME

  if (runtime === "nodejs") {
    const { loadMonorepoRootEnv } = await import("@/lib/load-root-env")
    loadMonorepoRootEnv()
    const { assertLiveProductionSecrets } =
      await import("@/lib/live-secrets-guard")
    assertLiveProductionSecrets(process.env)
  }

  if (runtime === "nodejs" || runtime === "edge") {
    await initializeTelemetry(runtime)
  }
}

// Sentry's Next.js request-error hook. No-ops when Sentry is not configured.
export const onRequestError = Sentry.captureRequestError
