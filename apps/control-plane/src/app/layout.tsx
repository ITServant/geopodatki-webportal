import "@repo/design-system/styles.css"
import "./globals.css"

import { PwaRegister } from "@itservant/mod-admin-ui/shell"
import type { Metadata, Viewport } from "next"
import type { ReactNode } from "react"

export const metadata: Metadata = {
  title: "Nadzorna plošča | admin.geopodatki.si",
  description:
    "Nadzorna plošča za upravljanje najemnikov, naročil in telemetrije",
  robots: { index: false, follow: false },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "geopodatki Admin",
  },
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: "/icons/apple-touch-icon.png",
  },
}

export const viewport: Viewport = {
  themeColor: "#B4532A",
}

const THEME_INIT_SCRIPT =
  '(function(){try{var t=localStorage.getItem("gp-admin-theme");var theme=(t==="dark"||t==="light")?t:"dark";document.documentElement.dataset.theme=theme;document.documentElement.classList.toggle("dark",theme==="dark");}catch(e){document.documentElement.dataset.theme="dark";document.documentElement.classList.add("dark");}})();'

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="sl" data-theme="dark" suppressHydrationWarning className="dark">
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-[var(--cp-bg)] font-sans text-[var(--cp-text)] antialiased">
        <PwaRegister
          swUrl="/sw.js"
          enabled={process.env.NODE_ENV === "production"}
        />
        {children}
      </body>
    </html>
  )
}
