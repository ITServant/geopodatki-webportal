"use client"

import type { ReactNode } from "react"

import { usePathname } from "@/lib/navigation"

export function MarketingChromeSwitch({
  children,
}: {
  readonly children: ReactNode
}) {
  const pathname = usePathname()

  if (pathname === "/portal" || pathname.startsWith("/portal/")) {
    return null
  }

  return <>{children}</>
}
