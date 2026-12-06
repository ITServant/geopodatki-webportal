import fs from "node:fs"
import path from "node:path"

import * as Sentry from "@sentry/nextjs"

import { initializeTelemetry } from "@/lib/telemetry"

function loadMonorepoRootEnv(): void {
  const candidates = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), "../../.env"),
  ]
  for (const envPath of candidates) {
    if (fs.existsSync(envPath)) {
      try {
        process.loadEnvFile(envPath)
      } catch {
        // Ignore malformed optional lines; explicit process.env takes precedence
      }
    }
  }
}

export async function register() {
  const runtime = process.env.NEXT_RUNTIME

  if (runtime === "nodejs") {
    loadMonorepoRootEnv()
  }

  if (runtime === "nodejs" || runtime === "edge") {
    await initializeTelemetry(runtime)
  }
}

// Sentry's Next.js request-error hook. No-ops when Sentry is not configured.
export const onRequestError = Sentry.captureRequestError
