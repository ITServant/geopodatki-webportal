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
  title: "geopodatki.si — Kataster, namenska raba in omejitve parcel",
  description:
    "Vpogled v slovenske parcele, hiše in stanovanja: kataster, namenska raba OPN, zazidljivost, predkupna pravica, dediščina eVRD in cene ETN.",
  openGraph: {
    type: "website",
    locale: "sl_SI",
    siteName: "geopodatki.si",
    url: "https://geopodatki.si",
    title: "geopodatki.si — Kataster, namenska raba in omejitve parcel",
    description:
      "Vpogled v slovenske parcele, hiše in stanovanja: kataster, namenska raba OPN, zazidljivost, predkupna pravica, dediščina eVRD in cene ETN.",
    images: [
      {
        url: "/api/og",
        width: 1200,
        height: 630,
        alt: "geopodatki.si — Kataster, namenska raba in omejitve parcel",
      },
    ],
  },
  appleWebApp: {
    capable: true,
    title: "Geopodatki",
    statusBarStyle: "default",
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
  const umamiWebsiteId = process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID?.trim()

  const umamiBeforeSendScript = String.raw`(function(){var emailRe=/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;var taxRe=/\bSI\s?\d{8}\b/gi;var tokRe=/\b(?:tok|token|key|secret|sk|pk|eyJ)[A-Za-z0-9_.-]{16,}\b/gi;var parcelRe=/^(\/(?:sl|en|de))?\/(analiza|povzetek)\/[^/?#]+\/[^/?#]+(?:\/.*)?$/;function normUrl(u){if(typeof u!=="string"||!u)return u;var o="",p=u;if(/^https?:\/\//i.test(u)){try{var url=new URL(u);o=url.origin;p=url.pathname;}catch(_){p=u.split(/[?#]/)[0]||u;}}else{p=u.split(/[?#]/)[0]||u;if(p&&p.charAt(0)!=="/")p="/"+p;}return o+p.replace(parcelRe,function(_,loc,sec){return(loc||"")+"/"+sec+"/:ko/:st";});}function scrubStr(s){return s.replace(emailRe,"[redacted-email]").replace(taxRe,"[redacted-taxid]").replace(tokRe,"[redacted-token]");}function scrub(v){if(typeof v==="string")return scrubStr(v);if(Array.isArray(v))return v.map(scrub);if(v&&typeof v==="object"){var out={};for(var k in v){if(Object.prototype.hasOwnProperty.call(v,k)){out[k]=(k==="url"||k==="referrer"||k==="path")?normUrl(v[k]):scrub(v[k]);}}return out;}return v;}var fn=function(_t,payload){if(!payload||typeof payload!=="object")return false;return scrub(payload);};window.gpUmamiBeforeSend=fn;window.umamiConfig=window.umamiConfig||{};window.umamiConfig.beforeSend=fn;})();`

  const themeInitScript = String.raw`(function(){try{var s=localStorage.getItem("gp-theme");var m=document.cookie.match(/(?:^|;\s*)gp-theme=(dark|light)(?:;|$)/);var c=m?m[1]:null;var t=(s==="dark"||s==="light")?s:(c==="dark"||c==="light")?c:"light";document.documentElement.dataset.theme=t;if(t==="dark"){document.documentElement.classList.add("dark");}else{document.documentElement.classList.remove("dark");}if(s!=="dark"&&s!=="light"&&(c==="dark"||c==="light")){localStorage.setItem("gp-theme",c);}if(!c&&(s==="dark"||s==="light")){document.cookie="gp-theme="+s+"; Path=/; Max-Age=31536000; SameSite=Lax";}}catch(e){try{var mc=document.cookie.match(/(?:^|;\s*)gp-theme=(dark|light)(?:;|$)/);var tc=mc?mc[1]:"light";document.documentElement.dataset.theme=tc;if(tc==="dark"){document.documentElement.classList.add("dark");}else{document.documentElement.classList.remove("dark");}}catch(_){document.documentElement.dataset.theme="light";document.documentElement.classList.remove("dark");}}})();`

  return (
    <html lang={locale} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <script
          id="umami-before-send"
          dangerouslySetInnerHTML={{ __html: umamiBeforeSendScript }}
        />
        <meta name="theme-color" content="#C8431A" />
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
        <TrackingScripts umamiWebsiteId={umamiWebsiteId} />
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
