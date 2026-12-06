import type { SVGProps } from "react"

export type LogoSize = 16 | 24 | 32

export function GeopodatkiMark({
  size = 24,
  className,
  ...props
}: Omit<SVGProps<SVGSVGElement>, "width" | "height"> & {
  size?: LogoSize | number
}) {
  const showDatumTicks = size >= 24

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
      {/* Ring r=12 centered at (32,32); outer edge at 20..44 */}
      <circle
        cx="32"
        cy="32"
        r="12"
        stroke="currentColor"
        strokeWidth={size <= 16 ? 7 : 5.5}
      />
      {/* Center datum dot */}
      <circle cx="32" cy="32" r={size <= 16 ? 5 : 4} fill="currentColor" />
      {/* N/E/S/W datum ticks with >= 8-unit ring clearance (gap 20 - 11 = 9 units) */}
      {showDatumTicks ? (
        <g stroke="currentColor" strokeWidth="4.5" strokeLinecap="round">
          <line x1="32" y1="3" x2="32" y2="11" />
          <line x1="32" y1="53" x2="32" y2="61" />
          <line x1="3" y1="32" x2="11" y2="32" />
          <line x1="53" y1="32" x2="61" y2="32" />
        </g>
      ) : null}
    </svg>
  )
}

export function Logo({
  markSize = 24,
  showWordmark = true,
  className = "",
}: {
  markSize?: LogoSize | number
  showWordmark?: boolean
  className?: string
}) {
  if (!showWordmark) {
    return (
      <span
        className={`inline-flex items-center text-[var(--gp-accent)] ${className}`}
      >
        <GeopodatkiMark size={markSize} />
      </span>
    )
  }

  return (
    <span
      className={`inline-flex items-baseline font-sans text-lg font-bold tracking-tight text-[var(--gp-ink)] select-none ${className}`}
      aria-label="geopodatki.si"
    >
      <span>ge</span>
      <span
        className="inline-flex translate-y-[0.12em] items-center text-[var(--gp-accent)]"
        style={{ marginLeft: "-0.020em", marginRight: "-0.055em" }}
      >
        <GeopodatkiMark size={Math.round(markSize * 0.72)} />
      </span>
      <span>podatki</span>
      <span className="font-mono text-xs font-medium text-[var(--gp-ink-muted)]">
        .si
      </span>
    </span>
  )
}
