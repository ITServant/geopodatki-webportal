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
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={className}
      {...props}
    >
      {/* Outer ring optically matched to Manrope 800 stem weight */}
      <circle
        cx="32"
        cy="32"
        r="24"
        stroke="currentColor"
        strokeWidth={isSmall ? 8 : 6}
      />
      {/* 45° diagonal surveyor notches at 24px+ */}
      {!isSmall ? (
        <g stroke="var(--gp-accent)" strokeWidth="4" strokeLinecap="round">
          <line x1="12" y1="12" x2="18" y2="18" />
          <line x1="52" y1="12" x2="46" y2="18" />
          <line x1="12" y1="52" x2="18" y2="46" />
          <line x1="52" y1="52" x2="46" y2="46" />
        </g>
      ) : null}
      {/* Precision inner target ring (24px+) and center datum dot */}
      {!isSmall ? (
        <circle
          cx="32"
          cy="32"
          r="11"
          stroke="var(--gp-accent)"
          strokeWidth="4.5"
        />
      ) : null}
      <circle cx="32" cy="32" r={isSmall ? 7 : 4.5} fill="var(--gp-accent)" />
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
  // 1.03x x-height overshoot so the Prism Target reads effortlessly as "o"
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
        style={{ marginLeft: "-0.018em", marginRight: "-0.048em" }}
      >
        <GeopodatkiMark size={glyphSize} />
      </span>
      <span>podatki</span>
    </span>
  )
}
