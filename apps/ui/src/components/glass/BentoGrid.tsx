"use client"

import { motion } from "framer-motion"

import { fadeSlideUp, staggerContainer } from "@/lib/motion"
import { cn } from "@/lib/styles"

interface BentoGridItemData {
  id: string
  title: string
  description?: string | null
  image?: null | { url: string }
  colSpan?: string
  rowSpan?: string
  variant?: "default" | "accent" | "minimal"
}

interface BentoGridProps {
  title: string
  subtitle?: string | null
  items: BentoGridItemData[]
  className?: string
}

const variantStyles = {
  default: "bg-white/10 dark:bg-black/10 border-white/20 dark:border-white/10",
  accent:
    "bg-brand-500/15 dark:bg-brand-500/20 border-brand-400/30 dark:border-brand-400/40",
  minimal: "bg-transparent border-transparent shadow-none",
}

const colSpanMap: Record<string, string> = {
  "1": "col-span-1",
  "2": "col-span-1 md:col-span-2",
  "3": "col-span-1 md:col-span-3",
}

const rowSpanMap: Record<string, string> = {
  "1": "row-span-1",
  "2": "row-span-1 md:row-span-2",
}

function BentoItem({
  item,
  index,
}: {
  item: BentoGridItemData
  index: number
}) {
  return (
    <motion.div
      variants={fadeSlideUp}
      className={cn(
        "rounded-2xl border p-6 shadow-xl backdrop-blur-md transition-all duration-300 hover:shadow-2xl",
        variantStyles[item.variant ?? "default"],
        colSpanMap[item.colSpan ?? "1"],
        rowSpanMap[item.rowSpan ?? "1"],
        "flex flex-col"
      )}
    >
      {item.image && (
        <div className="mb-4 overflow-hidden rounded-lg">
          <img
            src={item.image.url}
            alt={item.title}
            className="h-full w-full object-cover"
            loading="lazy"
          />
        </div>
      )}
      <h3 className="mb-2 text-lg font-semibold">{item.title}</h3>
      {item.description && (
        <p className="text-muted-foreground text-sm">{item.description}</p>
      )}
    </motion.div>
  )
}

export function BentoGrid({
  title,
  subtitle,
  items,
  className,
}: BentoGridProps) {
  return (
    <section className={cn("container mx-auto px-4 py-16 md:py-24", className)}>
      <motion.div
        className="mb-12 text-center"
        variants={staggerContainer}
        initial="hidden"
        whileInView="visible"
        viewport={{ once: true, amount: 0.2 }}
      >
        <motion.h2
          variants={fadeSlideUp}
          className="mb-4 text-3xl font-bold md:text-4xl"
        >
          {title}
        </motion.h2>
        {subtitle && (
          <motion.p
            variants={fadeSlideUp}
            className="text-muted-foreground mx-auto max-w-2xl text-lg"
          >
            {subtitle}
          </motion.p>
        )}
      </motion.div>

      <motion.div
        className="grid grid-cols-1 gap-6 md:grid-cols-3"
        variants={staggerContainer}
        initial="hidden"
        whileInView="visible"
        viewport={{ once: true, amount: 0.1 }}
      >
        {items.map((item, index) => (
          <BentoItem key={item.id} item={item} index={index} />
        ))}
      </motion.div>
    </section>
  )
}
