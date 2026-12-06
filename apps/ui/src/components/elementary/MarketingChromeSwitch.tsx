"use client"

import type { ReactNode } from "react"

import { usePathname } from "@/lib/navigation"

export function MarketingChromeSwitch({
  children,
}: {
  readonly children: ReactNode
}) {
  const pathname = usePathname()

  if (
    pathname === "/" ||
    pathname === "/pravno" ||
    pathname === "/brand-preview" ||
    pathname === "/portal" ||
    pathname.startsWith("/portal/")
  ) {
    return null
  }

  return <>{children}</>
}
