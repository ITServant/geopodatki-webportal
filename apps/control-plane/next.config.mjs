import path from "node:path"
import { fileURLToPath } from "node:url"

const __dirname = path.dirname(fileURLToPath(import.meta.url))

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  outputFileTracingRoot: path.join(__dirname, "../.."),
  reactStrictMode: true,
  transpilePackages: [
    "@itservant/core",
    "@itservant/mod-telemetry",
    "@repo/design-system",
    "@repo/db",
  ],
}

export default nextConfig
