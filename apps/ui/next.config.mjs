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
    optimizePackageImports: ["lucide-react", "@radix-ui/react-icons"],
  },
  reactCompiler: true,
  typescript: {
    ignoreBuildErrors: true,
  },
  transpilePackages: ["@repo/design-system", "@itservant/mod-admin-ui"],
  outputFileTracingIncludes: {
    "/**": [
      "../../node_modules/.pnpm/@img+sharp-linux-x64@*/node_modules/@img/sharp-linux-x64/**",
      "../../node_modules/.pnpm/@img+sharp-libvips-linux-x64@*/node_modules/@img/sharp-libvips-linux-x64/**",
      "../../node_modules/.pnpm/sharp@*/node_modules/sharp/**",
    ],
  },
  serverExternalPackages: [
    "sharp",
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
    formats: ["image/webp"],
    minimumCacheTTL: 60 * 60,
    deviceSizes: [420, 768, 1024, 1440, 2048],
    remotePatterns: [
      { protocol: "https", hostname: "geopodatki.si" },
      { protocol: "https", hostname: "ipi.eprostor.gov.si" },
      ...(process.env.NEXT_PUBLIC_S3_HOSTNAME
        ? [
            {
              protocol: "https",
              hostname: process.env.NEXT_PUBLIC_S3_HOSTNAME,
              pathname: "/**",
            },
          ]
        : []),
    ],
  },
  redirects: async () => [
    {
      source: "/pogoji-poslovanja",
      destination: "/pravno/pogoji",
      statusCode: 308,
    },
    {
      source: "/:locale(sl|en|de)/pogoji-poslovanja",
      destination: "/:locale/pravno/pogoji",
      statusCode: 308,
    },
    {
      source: "/zasebnost",
      destination: "/pravno/zasebnost",
      statusCode: 308,
    },
    {
      source: "/:locale(sl|en|de)/zasebnost",
      destination: "/:locale/pravno/zasebnost",
      statusCode: 308,
    },
  ],
  rewrites: async () => {
    const rawUpstream = (
      process.env.UMAMI_UPSTREAM_URL ??
      process.env.UMAMI_INTERNAL_URL ??
      "https://stats.sluga.me"
    ).trim()
    if (!rawUpstream) return []
    const upstream = rawUpstream.replace(/\/+$/, "")

    return [
      {
        source: "/u/script.js",
        destination: `${upstream}/script.js`,
      },
      {
        source: "/u/api/send",
        destination: `${upstream}/api/send`,
      },
    ]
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
        {
          key: "Cross-Origin-Opener-Policy",
          value: "same-origin-allow-popups",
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
    {
      source: "/:locale(sl|en|de)?/(analiza|racun|ponudba|narocilo)/:path*",
      headers: [
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "Cache-Control", value: "private, no-store, max-age=0" },
        { key: "X-Robots-Tag", value: "noindex, nofollow" },
      ],
    },
    {
      source: "/api/account/:path*",
      headers: [
        { key: "Referrer-Policy", value: "no-referrer" },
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
