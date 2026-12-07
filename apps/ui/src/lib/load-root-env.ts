import fs from "node:fs"
import path from "node:path"

export function loadMonorepoRootEnv(): void {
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
