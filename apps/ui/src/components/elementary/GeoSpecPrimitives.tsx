import type { ReactNode } from "react"

import { cn } from "@/lib/styles"

export function RegisterTag({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] px-2 py-0.5 font-mono text-[11px] font-semibold tracking-tight text-[var(--gp-ink)]",
        className
      )}
    >
      {children}
    </span>
  )
}

export type StatusBadgeVariant =
  | "active"
  | "on-demand"
  | "case-study"
  | "neutral"

export function StatusBadge({
  children,
  variant = "neutral",
  className,
}: {
  children: ReactNode
  variant?: StatusBadgeVariant
  className?: string
}) {
  const variantClasses =
    variant === "active"
      ? "gp-chip-positive-soft"
      : variant === "on-demand"
        ? "border border-[var(--gp-line-control)] bg-[var(--gp-surface-muted)] text-[var(--gp-ink)]"
        : variant === "case-study"
          ? "border border-[var(--gp-accent)]/40 bg-[var(--gp-surface-muted)] text-[var(--gp-accent-strong)] dark:text-[var(--gp-accent)]"
          : "border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] text-[var(--gp-ink-muted)]"

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold whitespace-nowrap",
        variantClasses,
        className
      )}
    >
      {variant === "active" ? (
        <span
          aria-hidden="true"
          className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--gp-positive-accent-border)]"
        />
      ) : null}
      {children}
    </span>
  )
}

export function TierPill({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <span
      className={cn(
        "gp-num inline-flex items-center rounded-md border border-[var(--gp-line)] bg-[var(--gp-bg)] px-2 py-0.5 font-mono text-[11px] font-semibold whitespace-nowrap text-[var(--gp-ink)]",
        className
      )}
    >
      {children}
    </span>
  )
}

export function CoordinateGridSurface({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-bg)]",
        className
      )}
      style={{
        backgroundImage:
          "linear-gradient(to right, var(--gp-map-grid) 1px, transparent 1px), linear-gradient(to bottom, var(--gp-map-grid) 1px, transparent 1px)",
        backgroundSize: "24px 24px",
      }}
    >
      {children}
    </div>
  )
}
