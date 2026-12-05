import { type ComponentType, createElement, type ReactNode } from "react"

export interface PortalLinkProps {
  readonly href: string
  readonly className?: string
  readonly children?: ReactNode
  readonly "aria-current"?: "page"
  readonly "aria-label"?: string
  readonly onClick?: () => void
}

export type PortalLinkComponent = ComponentType<PortalLinkProps>

export function DefaultPortalLink({
  href,
  className,
  children,
  onClick,
  ...rest
}: PortalLinkProps) {
  return createElement("a", { href, className, onClick, ...rest }, children)
}
