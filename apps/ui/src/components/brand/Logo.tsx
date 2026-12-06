import type { SVGProps } from "react"

export type LogoSize = 16 | 24 | 28 | 32 | 56
export type LogoVariant = "benchmark" | "prism" | "monument" | "horizon"

const KERNING_BY_VARIANT: Record<
  LogoVariant,
  { before: string; after: string }
> = {
  benchmark: { before: "-0.022em", after: "-0.052em" },
  prism: { before: "-0.018em", after: "-0.048em" },
  monument: { before: "-0.015em", after: "-0.045em" },
  horizon: { before: "-0.020em", after: "-0.050em" },
}

export function GeopodatkiMark({
  size = 24,
  variant = "benchmark",
  className,
  ...props
}: Omit<SVGProps<SVGSVGElement>, "width" | "height"> & {
  size?: LogoSize | number
  variant?: LogoVariant
}) {
  const showTicks = size >= 24

  if (variant === "prism") {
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
        <circle
          cx="32"
          cy="32"
          r="24"
          stroke="currentColor"
          strokeWidth={size <= 16 ? 7 : 5}
        />
        {showTicks ? (
          <g stroke="currentColor" strokeWidth="4" strokeLinecap="round">
            <line x1="11" y1="11" x2="17" y2="17" />
            <line x1="53" y1="11" x2="47" y2="17" />
            <line x1="11" y1="53" x2="17" y2="47" />
            <line x1="53" y1="53" x2="47" y2="47" />
          </g>
        ) : null}
        <circle
          cx="32"
          cy="32"
          r="11"
          stroke="var(--gp-accent)"
          strokeWidth={size <= 16 ? 6 : 4.5}
        />
        <circle cx="32" cy="32" r="4.5" fill="var(--gp-accent)" />
      </svg>
    )
  }

  if (variant === "monument") {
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
        <rect
          x="11"
          y="11"
          width="42"
          height="42"
          rx="14"
          stroke="currentColor"
          strokeWidth={size <= 16 ? 7 : 5.5}
        />
        {showTicks ? (
          <g stroke="currentColor" strokeWidth="4" strokeLinecap="round">
            <line x1="4" y1="16" x2="4" y2="4" />
            <line x1="4" y1="4" x2="16" y2="4" />
            <line x1="60" y1="48" x2="60" y2="60" />
            <line x1="60" y1="60" x2="48" y2="60" />
          </g>
        ) : null}
        <circle
          cx="32"
          cy="32"
          r={size <= 16 ? 8 : 6.5}
          fill="var(--gp-accent)"
        />
      </svg>
    )
  }

  if (variant === "horizon") {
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
        <path
          d="M 12 32 A 20 20 0 0 1 52 32"
          stroke="currentColor"
          strokeWidth={size <= 16 ? 8 : 6.5}
          strokeLinecap="round"
        />
        <path
          d="M 52 32 A 20 20 0 0 1 12 32"
          stroke="var(--gp-accent)"
          strokeWidth={size <= 16 ? 8 : 6.5}
          strokeLinecap="round"
        />
        {showTicks ? (
          <g stroke="currentColor" strokeWidth="4" strokeLinecap="round">
            <line x1="2" y1="32" x2="7" y2="32" />
            <line x1="57" y1="32" x2="62" y2="32" />
          </g>
        ) : null}
        <circle
          cx="32"
          cy="32"
          r={size <= 16 ? 7 : 6}
          fill="var(--gp-accent)"
        />
      </svg>
    )
  }

  // Variant A (default): Geodetic Benchmark Crosshair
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
      <circle
        cx="32"
        cy="32"
        r="13"
        stroke="currentColor"
        strokeWidth={size <= 16 ? 7.5 : 6.5}
      />
      <circle
        cx="32"
        cy="32"
        r={size <= 16 ? 5.5 : 5}
        fill="var(--gp-accent)"
      />
      {showTicks ? (
        <g stroke="currentColor" strokeWidth="4.5" strokeLinecap="round">
          <line x1="32" y1="2" x2="32" y2="10" />
          <line x1="32" y1="54" x2="32" y2="62" />
          <line x1="2" y1="32" x2="10" y2="32" />
          <line x1="54" y1="32" x2="62" y2="32" />
        </g>
      ) : null}
    </svg>
  )
}

export function Logo({
  markSize = 26,
  wordmarkPx,
  variant = "benchmark",
  showWordmark = true,
  className = "",
}: {
  markSize?: LogoSize | number
  wordmarkPx?: number
  variant?: LogoVariant
  showWordmark?: boolean
  className?: string
}) {
  if (!showWordmark) {
    return (
      <span
        className={`inline-flex items-center text-[var(--gp-ink)] ${className}`}
      >
        <GeopodatkiMark size={markSize} variant={variant} />
      </span>
    )
  }

  const fontSize = wordmarkPx ?? Math.max(markSize, 26)
  const glyphSize = Math.round(fontSize * 0.78)
  const kern = KERNING_BY_VARIANT[variant]

  return (
    <span
      className={`inline-flex items-baseline font-sans font-extrabold tracking-tight text-[var(--gp-ink)] select-none ${className}`}
      style={{ fontSize: `${fontSize}px`, lineHeight: 1 }}
      aria-label="geopodatki.si"
    >
      <span>ge</span>
      <span
        className="inline-flex translate-y-[0.1em] items-center text-[var(--gp-ink)]"
        style={{ marginLeft: kern.before, marginRight: kern.after }}
      >
        <GeopodatkiMark size={glyphSize} variant={variant} />
      </span>
      <span>podatki</span>
      <span
        className="font-mono font-medium text-[var(--gp-ink-muted)]"
        style={{ fontSize: `${Math.max(12, Math.round(fontSize * 0.48))}px` }}
      >
        .si
      </span>
    </span>
  )
}
