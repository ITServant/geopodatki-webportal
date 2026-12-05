"use client"

import { motion } from "framer-motion"

import { orbFloat } from "@/lib/motion"
import { cn } from "@/lib/styles"

interface GlassSectionProps {
  children: React.ReactNode
  className?: string
  variant?: "blue" | "teal" | "none" | "purple"
  animated?: boolean
}

const gradientVariants = {
  purple:
    "from-brand-900/20 via-transparent to-brand-800/20 dark:from-brand-900/30 dark:via-transparent dark:to-brand-800/30",
  blue: "from-blue-900/20 via-transparent to-cyan-900/20 dark:from-blue-900/30 dark:via-transparent dark:to-cyan-900/30",
  teal: "from-teal-900/20 via-transparent to-emerald-900/20 dark:from-teal-900/30 dark:via-transparent dark:to-emerald-900/30",
  none: "",
}

const orbColors = {
  purple: {
    top: "bg-brand-500/20 dark:bg-brand-500/30",
    bottom: "bg-brand-600/20 dark:bg-brand-600/30",
  },
  blue: {
    top: "bg-blue-500/20 dark:bg-blue-500/30",
    bottom: "bg-cyan-500/20 dark:bg-cyan-500/30",
  },
  teal: {
    top: "bg-teal-500/20 dark:bg-teal-500/30",
    bottom: "bg-emerald-500/20 dark:bg-emerald-500/30",
  },
  none: {
    top: "",
    bottom: "",
  },
}

export function GlassSection({
  children,
  className,
  variant = "purple",
  animated = true,
}: GlassSectionProps) {
  const orbs = orbColors[variant]

  return (
    <section
      className={cn(
        "relative overflow-hidden",
        "bg-gradient-to-br",
        gradientVariants[variant],
        className
      )}
    >
      {/* Animated gradient orbs with Framer Motion */}
      {variant !== "none" && (
        <>
          <motion.div
            animate={animated ? orbFloat.animate : undefined}
            className={cn(
              "absolute -top-40 -left-40 h-80 w-80 rounded-full blur-3xl",
              orbs.top
            )}
          />
          <motion.div
            animate={animated ? orbFloat.animate : undefined}
            className={cn(
              "absolute -right-40 -bottom-40 h-80 w-80 rounded-full blur-3xl",
              orbs.bottom
            )}
            style={{ animationDelay: "-3s" }}
          />
        </>
      )}

      <div className="relative z-10 container mx-auto px-4 py-16 md:py-24">
        {children}
      </div>
    </section>
  )
}
