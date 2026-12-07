import "@repo/design-system/styles.css"
import "./globals.css"

import type { ReactNode } from "react"

export const metadata = {
  title: "Command center",
  description: "Tenant entitlement registry, telemetry, and advisory radar",
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-[#0B0C0E] text-zinc-100 antialiased">
        {children}
      </body>
    </html>
  )
}
