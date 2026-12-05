/**
 * Shared Framer Motion configuration for mobile-first micro-interactions.
 * Provides reusable animation variants and a performance-optimized wrapper.
 */

import type { Variants } from "framer-motion"

// ─── Performance: reduce motion for users who prefer it ───
export const reducedMotion = {
  hidden: {},
  visible: {},
}

// ─── Fade + Slide Up (cards, sections entering viewport) ───
export const fadeSlideUp: Variants = {
  hidden: { opacity: 0, y: 24 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { type: "spring", stiffness: 300, damping: 30 },
  },
}

// ─── Fade + Scale (cards on tap / hover) ───
export const tapScale: Variants = {
  tap: { scale: 0.97 },
  hover: { scale: 1.02 },
}

// ─── Stagger children (for grid / list reveals) ───
export const staggerContainer: Variants = {
  hidden: {},
  visible: {
    transition: {
      staggerChildren: 0.08,
      delayChildren: 0.1,
    },
  },
}

// ─── Drawer / Mobile Navigation ───
export const drawerOverlay: Variants = {
  closed: { opacity: 0, transition: { duration: 0.2 } },
  open: { opacity: 1, transition: { duration: 0.2 } },
}

export const drawerPanel: Variants = {
  closed: {
    x: "100%",
    transition: { type: "spring", damping: 30, stiffness: 300 },
  },
  open: { x: 0, transition: { type: "spring", damping: 30, stiffness: 300 } },
}

// ─── Glass orb float (gentle continuous animation) ───
export const orbFloat = {
  animate: {
    y: [0, -12, 0],
    transition: {
      duration: 6,
      repeat: Infinity,
      ease: "easeInOut" as const,
    },
  },
}
