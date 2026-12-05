import path from "node:path"
import { fileURLToPath } from "node:url"

import { withSentryConfig } from "@sentry/nextjs"
import plugin from "next-intl/plugin"

import { env } from "./src/env.mjs"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const withNextIntl = plugin("./src/lib/i18n.ts")

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: env.NEXT_OUTPUT,
  outputFileTracingRoot: path.join(__dirname, "../.."),
  reactStrictMode: true,
  devIndicators: {
    position: "bottom-right",
  },
  allowedDevOrigins: ["localhost", "127.0.0.1"],
  experimental: {
    turbopackFileSystemCacheForDev: true,
  },
  reactCompiler: true,
  typescript: {
    ignoreBuildErrors: true,
  },
  transpilePackages: ["@repo/design-system", "@itservant/mod-admin-ui"],
  serverExternalPackages: [
    "pino",
    "pino-pretty",
    "@azure/monitor-opentelemetry",
    "@tiptap/core",
    "@tiptap/react",
    "@tiptap/pm",
    "@tiptap/starter-kit",
    "prosemirror-model",
    "prosemirror-state",
    "prosemirror-view",
  ],
  images: {
    dangerouslyAllowLocalIP: true,
    formats: ["image/webp"],
    minimumCacheTTL: 60 * 60,
    deviceSizes: [420, 768, 1024, 1440, 2048],
    remotePatterns: [
      { protocol: "https", hostname: "*" },
      { protocol: "http", hostname: "127.0.0.1" },
      {
        protocol: "http",
        // eslint-disable-next-line sonarjs/no-hardcoded-ip -- Internal home lab S3 endpoint fallback
        hostname: process.env.NEXT_PUBLIC_S3_HOSTNAME || "192.168.200.200",
        port: "9000",
        pathname: "/**",
      },
      {
        protocol: "http",
        // eslint-disable-next-line sonarjs/no-hardcoded-ip -- Internal home lab S3 endpoint fallback
        hostname: process.env.NEXT_PUBLIC_S3_HOSTNAME || "192.168.200.200",
        pathname: "/**",
      },
    ],
  },
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        {
          key: "Strict-Transport-Security",
          value: "max-age=63072000; includeSubDomains; preload",
        },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        {
          key: "Permissions-Policy",
          value: "camera=(), microphone=(), geolocation=()",
        },
      ],
    },
    {
      source: "/portal/:path*",
      headers: [
        { key: "Cache-Control", value: "private, no-store, max-age=0" },
        { key: "X-Robots-Tag", value: "noindex, nofollow" },
      ],
    },
    {
      source: "/:locale(sl|en|de)/portal/:path*",
      headers: [
        { key: "Cache-Control", value: "private, no-store, max-age=0" },
        { key: "X-Robots-Tag", value: "noindex, nofollow" },
      ],
    },
  ],
}

const withConfig = (() => {
  let config = withNextIntl(nextConfig)

  config = withSentryConfig(config, {
    org: env.SENTRY_ORG,
    project: env.SENTRY_PROJECT,
    authToken: env.SENTRY_AUTH_TOKEN,
    silent: !process.env.CI,
    widenClientFileUpload: true,
    reactComponentAnnotation: { enabled: true },
    hideSourceMaps: true,
    disableLogger: true,
  })

  return config
})()

export default withConfig
