import { headers } from "next/headers"
import { notFound } from "next/navigation"
import { setRequestLocale } from "next-intl/server"
import type { ReactNode } from "react"

import { PortalStarterShell } from "@/components/portal/PortalStarterShell"
import { getSessionSSR } from "@/lib/auth"
import { isValidLocale } from "@/lib/navigation"

export default async function PortalLayout({
  children,
  params,
}: {
  readonly children: ReactNode
  readonly params: Promise<{ locale: string }>
}) {
  const { locale } = await params

  if (!isValidLocale(locale)) {
    notFound()
  }

  setRequestLocale(locale)

  const requestHeaders = await headers()
  const session = await getSessionSSR(requestHeaders)

  return (
    <PortalStarterShell locale={locale} session={session}>
      {children}
    </PortalStarterShell>
  )
}
