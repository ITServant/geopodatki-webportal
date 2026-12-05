"use client"

import type { LiquidGlass } from "@ybouane/liquidglass"
import { useEffect, useRef, useState } from "react"

import { cn } from "@/lib/styles"

interface LiquidGlassSectionProps {
  children: React.ReactNode
  backgroundSibling: React.ReactNode
  className?: string
  enabled?: boolean
}

/**
 * LiquidGlassSection — WebGL liquid glass refraction wrapper.
 *
 * Dynamically imports @ybouane/liquidglass and initializes it on the root
 * container. Follows the strict DOM layout rules required by the library:
 *
 * 1. **Root sibling pattern** — Backgrounds (gradients, images) live in an
 *    absolutely positioned sibling element, NOT on the root itself.
 * 2. **Direct child enforcement** — Elements with `.glass-surface` class
 *    must be direct children of the root container.
 * 3. **No `:first-child` CSS selectors** — The library injects a `<canvas>`
 *    as the first child of every glass node.
 *
 * Falls back to CSS glass styling when WebGL is disabled, unavailable, or
 * when the user prefers reduced motion.
 */
export function LiquidGlassSection({
  children,
  backgroundSibling,
  className,
  enabled = true,
}: LiquidGlassSectionProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const [isReady, setIsReady] = useState(false)
  const instanceRef = useRef<LiquidGlass | null>(null)

  useEffect(() => {
    const root = rootRef.current
    if (!root) return

    // Check OS-level reduced motion preference
    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches
    if (prefersReducedMotion) return

    // Check global build-time feature flag
    const isFeatureEnabled =
      process.env.NEXT_PUBLIC_ENABLE_LIQUID_GLASS === "true"
    if (!isFeatureEnabled || !enabled) return

    let instance: LiquidGlass | null = null
    let destroyed = false

    const initEngine = async () => {
      try {
        const { LiquidGlass: LiquidGlassClass } =
          await import("@ybouane/liquidglass")

        const glassElements = root.querySelectorAll<HTMLElement>(
          ":scope .glass-surface"
        )
        if (glassElements.length === 0) return

        instance = await LiquidGlassClass.init({
          root,
          glassElements: Array.from(glassElements),
        })

        instanceRef.current = instance

        if (!destroyed) {
          setIsReady(true)
        }
      } catch {
        // WebGL init failed — silently fall back to CSS glass
      }
    }

    initEngine()

    return () => {
      destroyed = true
      instance?.destroy()
      instanceRef.current = null
      setIsReady(false)
    }
  }, [enabled])

  return (
    <div ref={rootRef} className={cn("relative overflow-hidden", className)}>
      {/* Background layer: Must be a sibling because the root element itself is uncaptured */}
      <div className="absolute inset-0 z-0">{backgroundSibling}</div>

      {/* Foreground glass layer */}
      <div
        className={cn(
          "relative z-10 transition-opacity duration-500",
          isReady ? "opacity-100" : "css-glass-fallback opacity-95"
        )}
      >
        {children}
      </div>
    </div>
  )
}

LiquidGlassSection.displayName = "LiquidGlassSection"
