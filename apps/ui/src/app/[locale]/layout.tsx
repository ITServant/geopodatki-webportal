import "@/styles/globals.css"

import type { Metadata, Viewport } from "next"
import { notFound } from "next/navigation"
import { setRequestLocale } from "next-intl/server"

import { CookieConsent } from "@/components/elementary/CookieConsent"
import { ErrorBoundary } from "@/components/elementary/ErrorBoundary"
import { MarketingChromeSwitch } from "@/components/elementary/MarketingChromeSwitch"
import { NewYear2027Notice } from "@/components/elementary/NewYear2027Notice"
import { PwaRegister } from "@/components/elementary/PwaRegister"
import StrapiPreviewListener from "@/components/elementary/StrapiPreviewListener"
import { TailwindIndicator } from "@/components/elementary/TailwindIndicator"
import StrapiFooter from "@/components/page-builder/single-types/footer/StrapiFooter"
import StrapiNavbar from "@/components/page-builder/single-types/navbar/StrapiNavbar"
import { ClientProviders } from "@/components/providers/ClientProviders"
import { ServerProviders } from "@/components/providers/ServerProviders"
import TrackingScripts from "@/components/providers/TrackingScripts"
import { Toaster } from "@/components/ui/sonner"
import { debugStaticParams } from "@/lib/build"
import { fontIbmPlexMono, fontManrope } from "@/lib/fonts"
import { isValidLocale, routing } from "@/lib/navigation"
import { cn } from "@/lib/styles"

export const metadata: Metadata = {
  metadataBase: new URL("https://geopodatki.si"),
  title:
    "geopodatki — Kataster, namenska raba, zazidljivost in omejitve na enem mestu",
  description:
    "Kataster nepremičnin za slovenske parcele, hiše in stanovanja: namenska raba OPN/OPPN, zazidljivost, zakonite predkupne pravice, varovalni pasovi, kulturna dediščina eVRD in tržne cene ETN.",
  openGraph: {
    type: "website",
    locale: "sl_SI",
    siteName: "geopodatki.si",
    url: "https://geopodatki.si",
    title:
      "geopodatki — Kataster, namenska raba, zazidljivost in omejitve na enem mestu",
    description:
      "Kataster nepremičnin za slovenske parcele, hiše in stanovanja: namenska raba OPN/OPPN, zazidljivost, zakonite predkupne pravice, varovalni pasovi, kulturna dediščina eVRD in tržne cene ETN.",
  },
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/favicon.ico", sizes: "16x16 32x32" },
    ],
  },
}

export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FAFAF9" },
    { media: "(prefers-color-scheme: dark)", color: "#0B111A" },
  ],
}

export function generateStaticParams() {
  const locales = routing.locales.map((locale) => ({ locale }))
  debugStaticParams(locales, "[locale]")

  return locales
}

/**
 * This allows you to make following env variables RUNTIME.
 *
 * Following variables aren't going to be embedded during the build-time. To avoid embedding,
 * you must not use "NEXT_PUBLIC_" prefix for env variable that you want to keep
 * private and dynamic at runtime.
 *
 * Instead, use this method to pass only the required env variables to the client side.
 * To access them from CSR or SSR context, read them using `getEnvVar()` helper.
 *
 * Do not include "STRAPI_URL", we want to keep it private (hence why we use proxying).
 */
function buildCsrConfig(): string {
  const csrEnvNames = [
    "NODE_ENV",
    "DEBUG_STRAPI_CLIENT_API_CALLS",
    "SHOW_NON_BLOCKING_ERRORS",
    "APP_PUBLIC_URL",
    "IMGPROXY_URL",
    "UMAMI_WEBSITE_ID",
  ]

  return JSON.stringify({
    ...csrEnvNames.reduce(
      (acc, curr) => {
        acc[curr] = process.env?.[curr]

        return acc
      },
      {} as Record<string, string | undefined>
    ),
  })
}

export default async function RootLayout({
  children,
  params,
}: LayoutProps<"/[locale]">) {
  const { locale } = await params

  if (!isValidLocale(locale)) {
    notFound()
  }
  // Enable static rendering
  // https://next-intl-docs.vercel.app/docs/getting-started/app-router/with-i18n-routing#static-rendering
  setRequestLocale(locale)

  const csrConfig = buildCsrConfig()

  const themeInitScript = String.raw`(function(){var sys=function(){try{return window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";}catch(_){return"light";}};try{var s=localStorage.getItem("gp-theme");var m=document.cookie.match(/(?:^|;\s*)gp-theme=(dark|light)(?:;|$)/);var c=m?m[1]:null;var t=(s==="dark"||s==="light")?s:(c==="dark"||c==="light")?c:sys();document.documentElement.dataset.theme=t;if(t==="dark"){document.documentElement.classList.add("dark");}else{document.documentElement.classList.remove("dark");}if(s!=="dark"&&s!=="light"&&(c==="dark"||c==="light")){localStorage.setItem("gp-theme",c);}if(!c&&(s==="dark"||s==="light")){document.cookie="gp-theme="+s+"; Path=/; Max-Age=31536000; SameSite=Lax";}}catch(e){try{var mc=document.cookie.match(/(?:^|;\s*)gp-theme=(dark|light)(?:;|$)/);var tc=mc?mc[1]:sys();document.documentElement.dataset.theme=tc;if(tc==="dark"){document.documentElement.classList.add("dark");}else{document.documentElement.classList.remove("dark");}}catch(_){var ts=sys();document.documentElement.dataset.theme=ts;if(ts==="dark"){document.documentElement.classList.add("dark");}else{document.documentElement.classList.remove("dark");}}}})();`

  return (
    <html lang={locale} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <link rel="manifest" href="/manifest.json" />
        <meta name="theme-color" content="#C8431A" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <meta name="apple-mobile-web-app-title" content="geopodatki.si" />
      </head>
      <body
        className={cn(
          "min-h-screen bg-[var(--gp-bg)] font-sans text-[var(--gp-ink)] antialiased",
          fontManrope.variable,
          fontIbmPlexMono.variable
        )}
      >
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:rounded-lg focus:bg-[var(--gp-accent-strong)] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-[var(--gp-accent-contrast)] focus:shadow-lg focus:outline-none"
        >
          Preskoči na vsebino
        </a>
        <script
          id="csr-config"
          dangerouslySetInnerHTML={{
            __html: `window.CSR_CONFIG = window.CSR_CONFIG || {};
            window.CSR_CONFIG = ${csrConfig};`.trim(),
          }}
        />
        <CookieConsent />
        <NewYear2027Notice />
        <PwaRegister />
        <TrackingScripts />
        <ServerProviders>
          <StrapiPreviewListener />
          <ClientProviders>
            <div className="relative flex min-h-screen flex-col">
              <MarketingChromeSwitch>
                <ErrorBoundary showErrorMessage>
                  <StrapiNavbar locale={locale} />
                </ErrorBoundary>
              </MarketingChromeSwitch>

              <main id="main-content" className="flex-1">
                <div>{children}</div>
              </main>

              <TailwindIndicator />

              <Toaster />

              <MarketingChromeSwitch>
                <ErrorBoundary hideFallback>
                  <StrapiFooter locale={locale} />
                </ErrorBoundary>
              </MarketingChromeSwitch>
            </div>
          </ClientProviders>
        </ServerProviders>
      </body>
    </html>
  )
}
