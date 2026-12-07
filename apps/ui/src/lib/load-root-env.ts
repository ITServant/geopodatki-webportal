import fs from "node:fs"
import path from "node:path"

export function loadMonorepoRootEnv(): void {
  if (process.env.NODE_ENV === "production") {
    return
  }
  const rootDir = path.resolve(process.cwd(), "..", "..")
  const candidates = [
    path.join(process.cwd(), ".env"),
    path.join(rootDir, ".env"),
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
