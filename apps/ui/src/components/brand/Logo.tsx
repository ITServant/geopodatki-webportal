import type { SVGProps } from "react"

export type LogoSize = 16 | 24 | 26 | 28 | 32 | 56

export function GeopodatkiMark({
  size = 24,
  className,
  ...props
}: Omit<SVGProps<SVGSVGElement>, "width" | "height"> & {
  size?: LogoSize | number
}) {
  const isSmall = size <= 16

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
      {...props}
    >
      {/* 270° primary arc (3 o'clock clockwise to 12 o'clock) */}
      <path
        d="M 20.42 13.18 A 8.5 8.5 0 1 1 10.82 3.58"
        stroke="currentColor"
        strokeWidth={isSmall ? 3.2 : 2.8}
        strokeLinecap="butt"
      />
      {/* 90° North-East data/bearing quadrant arc (12 o'clock to 3 o'clock) */}
      <path
        d="M 13.18 3.58 A 8.5 8.5 0 0 1 20.42 10.82"
        stroke="var(--gp-accent)"
        strokeWidth={isSmall ? 3.2 : 2.8}
        strokeLinecap="butt"
      />
      {/* Center datum dot */}
      <circle cx="12" cy="12" r={isSmall ? 2.8 : 2.5} fill="var(--gp-accent)" />
    </svg>
  )
}

export function Logo({
  markSize = 26,
  wordmarkPx,
  showWordmark = true,
  className = "",
}: {
  markSize?: LogoSize | number
  wordmarkPx?: number
  showWordmark?: boolean
  className?: string
}) {
  if (!showWordmark) {
    return (
      <span
        className={`inline-flex items-center text-[var(--gp-ink)] ${className}`}
      >
        <GeopodatkiMark size={markSize} />
      </span>
    )
  }

  const fontSize = wordmarkPx ?? Math.max(markSize, 26)
  // 1.03x x-height overshoot so the datum ring reads effortlessly as "o"
  const glyphSize = Math.round(fontSize * 0.72 * 1.03)

  return (
    <span
      className={`inline-flex items-baseline font-sans font-extrabold tracking-tight text-[var(--gp-ink)] select-none ${className}`}
      style={{ fontSize: `${fontSize}px`, lineHeight: 1 }}
      aria-label="geopodatki"
    >
      <span>ge</span>
      <span
        className="inline-flex translate-y-[0.09em] items-center text-[var(--gp-ink)]"
        style={{ marginLeft: "-0.015em", marginRight: "-0.045em" }}
      >
        <GeopodatkiMark size={glyphSize} />
      </span>
      <span>podatki</span>
    </span>
  )
}
