"use client"

import { cn } from "@/lib/styles"

interface GlassCardProps {
  children: React.ReactNode
  variant?: "light" | "dark" | "auto"
  className?: string
  blur?: "sm" | "md" | "lg"
  as?: "div" | "section" | "article"
}

const blurMap = {
  sm: "backdrop-blur-sm",
  md: "backdrop-blur-md",
  lg: "backdrop-blur-lg",
}

export function GlassCard({
  children,
  variant = "auto",
  className,
  blur = "md",
  as: Component = "div",
}: GlassCardProps) {
  return (
    <Component
      className={cn(
        "rounded-2xl border shadow-xl transition-all duration-300",
        "hover:translate-y-[-2px] hover:shadow-2xl",
        "bg-white/10 dark:bg-black/10",
        "border-white/20 dark:border-white/10",
        blurMap[blur],
        "animate-fade-in-up",
        className
      )}
    >
      {children}
    </Component>
  )
}

export function GlassCardHeader({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  return <div className={cn("px-6 pt-6 pb-2", className)}>{children}</div>
}

export function GlassCardContent({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  return <div className={cn("px-6 py-4", className)}>{children}</div>
}

export function GlassCardFooter({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  return <div className={cn("px-6 pt-2 pb-6", className)}>{children}</div>
}
