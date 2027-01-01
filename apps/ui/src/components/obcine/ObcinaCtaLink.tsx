"use client"

import type { ReactNode } from "react"

import { trackUmamiEvent } from "@/lib/analytics"
import { Link } from "@/lib/navigation"

export interface ObcinaCtaLinkProps {
  href: string
  slug: string
  target: "map" | "search"
  className?: string
  children: ReactNode
}

export function ObcinaCtaLink({
  href,
  slug,
  target,
  className,
  children,
}: ObcinaCtaLinkProps) {
  return (
    <Link
      href={href}
      onClick={() => {
        trackUmamiEvent("obcina_cta_click", { slug, target })
      }}
      className={className}
    >
      {children}
    </Link>
  )
}
