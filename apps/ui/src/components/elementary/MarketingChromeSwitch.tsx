"use client"

import type { ReactNode } from "react"

import { usePathname } from "@/lib/navigation"

const SELF_CONTAINED_PREFIXES = [
  "/pravno",
  "/portal",
  "/zemljevid",
  "/iskalnik",
  "/izracun",
  "/cenik",
  "/povzetek",
  "/analiza",
  "/obcina",
  "/k.o.",
  "/ponudba",
  "/ponudba-po-meri",
  "/moje",
  "/partnerji",
  "/vodnik",
  "/api-docs",
]

export function MarketingChromeSwitch({
  children,
}: {
  readonly children: ReactNode
}) {
  const pathname = usePathname()

  if (
    pathname === "/" ||
    SELF_CONTAINED_PREFIXES.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
    )
  ) {
    return null
  }

  return <>{children}</>
}
