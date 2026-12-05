"use client"

import { motion, useMotionValue, useSpring, useTransform } from "framer-motion"
import { useRef } from "react"

import { fadeSlideUp, orbFloat, staggerContainer } from "@/lib/motion"
import { cn } from "@/lib/styles"

interface GlassPanelData {
  id: string
  title: string
  description?: string | null
  icon?: null | { url: string }
  blurLevel?: "sm" | "md" | "lg"
}

interface FeatureBadgeData {
  id: string
  label: string
  icon?: null | { url: string }
}

interface InteractiveGlassHeroProps {
  title: string
  subtitle?: string | null
  description?: string | null
  primaryLink?: null | { label: string; href?: string }
  secondaryLink?: null | { label: string; href?: string }
  backgroundImage?: null | { url: string }
  variant?: "purple" | "blue" | "teal"
  badges?: FeatureBadgeData[]
  glassPanels?: GlassPanelData[]
}

const blurMap = {
  sm: "backdrop-blur-sm",
  md: "backdrop-blur-md",
  lg: "backdrop-blur-lg",
}

const gradientVariants: Record<string, string> = {
  purple:
    "from-brand-900/20 via-transparent to-brand-800/20 dark:from-brand-900/30 dark:via-transparent dark:to-brand-800/30",
  blue: "from-blue-900/20 via-transparent to-cyan-900/20 dark:from-blue-900/30 dark:via-transparent dark:to-cyan-900/30",
  teal: "from-teal-900/20 via-transparent to-emerald-900/20 dark:from-teal-900/30 dark:via-transparent dark:to-emerald-900/30",
}

const orbColors: Record<string, [string, string]> = {
  purple: [
    "bg-brand-500/20 dark:bg-brand-500/30",
    "bg-brand-600/20 dark:bg-brand-600/30",
  ],
  blue: [
    "bg-brand-600/20 dark:bg-brand-600/30",
    "bg-cyan-500/20 dark:bg-cyan-500/30",
  ],
  teal: [
    "bg-teal-500/20 dark:bg-teal-500/30",
    "bg-emerald-500/20 dark:bg-emerald-500/30",
  ],
}

// ─── 3D Tilt Hook ───
function useTilt() {
  const x = useMotionValue(0.5)
  const y = useMotionValue(0.5)

  useSpring(x, { stiffness: 150, damping: 15 })
  useSpring(y, { stiffness: 150, damping: 15 })

  const rotateX = useTransform(y, [0, 1], [8, -8])
  const rotateY = useTransform(x, [0, 1], [-8, 8])

  function handleMouse(e: React.MouseEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    x.set((e.clientX - rect.left) / rect.width)
    y.set((e.clientY - rect.top) / rect.height)
  }

  function handleReset() {
    x.set(0.5)
    y.set(0.5)
  }

  return { rotateX, rotateY, handleMouse, handleReset }
}

// ─── Parallax card for glass panels ───
function GlassPanelCard({
  panel,
  index,
}: {
  panel: GlassPanelData
  index: number
}) {
  const { rotateX, rotateY, handleMouse, handleReset } = useTilt()
  const isEven = index % 2 === 0

  return (
    <motion.div
      variants={fadeSlideUp}
      style={{
        rotateX: rotateX,
        rotateY: rotateY,
        perspective: 1000,
      }}
      onMouseMove={handleMouse}
      onMouseLeave={handleReset}
      className={cn(
        "rounded-2xl border p-6 shadow-xl transition-shadow duration-300",
        "bg-white/10 dark:bg-black/10",
        "border-white/20 dark:border-white/10",
        "hover:shadow-2xl",
        blurMap[panel.blurLevel ?? "md"],
        isEven ? "translate-y-4 md:translate-y-8" : ""
      )}
    >
      <h3 className="mb-2 text-lg font-semibold">{panel.title}</h3>
      {panel.description && (
        <p className="text-muted-foreground text-sm">{panel.description}</p>
      )}
    </motion.div>
  )
}

// ─── Floating badge ───
function FloatingBadge({
  badge,
  index,
}: {
  badge: FeatureBadgeData
  index: number
}) {
  // Use deterministic offset based on index to avoid Math.random() impure call
  const floatDuration = 4 + (index % 3) * 1.5

  return (
    <motion.div
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium shadow-sm",
        "bg-white/20 dark:bg-black/20",
        "border-white/30 dark:border-white/15",
        "backdrop-blur-sm"
      )}
      animate={{
        y: [0, -6, 0],
        transition: {
          duration: floatDuration,
          repeat: Infinity,
          ease: "easeInOut",
        },
      }}
    >
      {badge.label}
    </motion.div>
  )
}

export function InteractiveGlassHero({
  title,
  subtitle,
  description,
  primaryLink,
  secondaryLink,
  backgroundImage,
  variant = "purple",
  badges,
  glassPanels,
}: InteractiveGlassHeroProps) {
  const heroRef = useRef<HTMLDivElement>(null)
  const { handleMouse: handleHeroMouse, handleReset: handleHeroReset } =
    useTilt()
  const orbs = orbColors[variant] ?? ["", ""]

  return (
    <section
      ref={heroRef}
      onMouseMove={handleHeroMouse}
      onMouseLeave={handleHeroReset}
      className={cn(
        "relative min-h-[80vh] overflow-hidden",
        "bg-gradient-to-br",
        gradientVariants[variant]
      )}
    >
      {/* Ambient mesh orbs */}
      <motion.div
        animate={orbFloat.animate}
        className={cn(
          "absolute -top-40 -left-40 h-96 w-96 rounded-full blur-3xl",
          orbs[0]
        )}
      />
      <motion.div
        animate={{
          ...orbFloat.animate,
          transition: { ...orbFloat.animate.transition, delay: 2 },
        }}
        className={cn(
          "absolute top-1/3 right-20 h-64 w-64 rounded-full blur-3xl",
          orbs[1]
        )}
      />
      <motion.div
        animate={{
          ...orbFloat.animate,
          transition: { ...orbFloat.animate.transition, delay: 4 },
        }}
        className={cn(
          "absolute -bottom-32 left-1/3 h-72 w-72 rounded-full blur-3xl",
          orbs[0]
        )}
      />

      <div className="relative z-10 container mx-auto flex min-h-[80vh] flex-col items-center justify-center px-4 py-16 md:flex-row md:py-24">
        {/* Left: main content */}
        <motion.div
          className="flex flex-col items-center gap-6 text-center md:w-1/2 md:items-start md:text-left"
          variants={staggerContainer}
          initial="hidden"
          animate="visible"
        >
          {/* Badges */}
          {badges && badges.length > 0 && (
            <motion.div
              variants={fadeSlideUp}
              className="mb-2 flex flex-wrap gap-2"
            >
              {badges.map((badge, idx) => (
                <FloatingBadge key={badge.id} badge={badge} index={idx} />
              ))}
            </motion.div>
          )}

          <motion.h1
            variants={fadeSlideUp}
            className="text-4xl font-bold tracking-tight md:text-5xl lg:text-6xl"
          >
            {title}
          </motion.h1>

          {subtitle && (
            <motion.p
              variants={fadeSlideUp}
              className="text-muted-foreground max-w-xl text-lg"
            >
              {subtitle}
            </motion.p>
          )}

          {description && (
            <motion.div
              variants={fadeSlideUp}
              className="text-muted-foreground max-w-xl text-base leading-relaxed"
            >
              {description}
            </motion.div>
          )}

          {/* CTA buttons */}
          <motion.div
            variants={fadeSlideUp}
            className="mt-4 flex flex-col gap-3 sm:flex-row"
          >
            {primaryLink?.label && (
              <a
                href={primaryLink.href ?? "#"}
                className={cn(
                  "inline-flex items-center justify-center rounded-xl px-6 py-3 text-sm font-semibold shadow-lg transition-all duration-300 hover:translate-y-[-2px] hover:shadow-xl",
                  "bg-brand text-brand-foreground hover:bg-brand/80"
                )}
              >
                {primaryLink.label}
              </a>
            )}
            {secondaryLink?.label && (
              <a
                href={secondaryLink.href ?? "#"}
                className={cn(
                  "inline-flex items-center justify-center rounded-xl px-6 py-3 text-sm font-semibold shadow-lg transition-all duration-300 hover:translate-y-[-2px] hover:shadow-xl",
                  "text-foreground border border-white/20 bg-white/20 hover:bg-white/30 dark:bg-black/20 dark:hover:bg-black/30"
                )}
              >
                {secondaryLink.label}
              </a>
            )}
          </motion.div>
        </motion.div>

        {/* Right: glass panels */}
        {glassPanels && glassPanels.length > 0 && (
          <motion.div
            className="mt-12 grid w-full max-w-lg grid-cols-1 gap-6 md:mt-0 md:w-1/2 md:pl-12"
            variants={staggerContainer}
            initial="hidden"
            animate="visible"
          >
            {glassPanels.map((panel, index) => (
              <GlassPanelCard key={panel.id} panel={panel} index={index} />
            ))}
          </motion.div>
        )}
      </div>
    </section>
  )
}
