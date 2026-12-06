export function LayersIsometricGraphic() {
  return (
    <svg
      viewBox="0 0 360 124"
      role="img"
      aria-label="Tri plasti pregleda nepremičnine: zemljišče, pravila gradnje in poročilo"
      className="h-auto w-full rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-2"
    >
      {/* Layer 1: Parcel & Boundaries */}
      <g transform="translate(8, 20)">
        <polygon
          points="52,0 104,24 52,48 0,24"
          fill="var(--gp-surface)"
          stroke="var(--gp-line-control)"
          strokeWidth="1.5"
        />
        <polygon
          points="52,11 82,25 52,39 22,25"
          fill="var(--gp-map-nrp-residential)"
          stroke="var(--gp-accent)"
          strokeWidth="1.5"
        />
        <text
          x="52"
          y="84"
          textAnchor="middle"
          fontSize="10.5"
          fontWeight="600"
          fill="var(--gp-ink)"
        >
          1. Zemljišče
        </text>
      </g>

      {/* Connector 1 -> 2 */}
      <path
        d="M 114 44 L 128 44"
        stroke="var(--gp-line-control)"
        strokeWidth="1.5"
        strokeDasharray="3 2"
      />

      {/* Layer 2: Zoning & Rules */}
      <g transform="translate(130, 20)">
        <polygon
          points="50,0 100,24 50,48 0,24"
          fill="var(--gp-surface)"
          stroke="var(--gp-status-ok)"
          strokeWidth="1.5"
        />
        <rect
          x="38"
          y="18"
          width="24"
          height="12"
          rx="2"
          fill="var(--gp-status-ok)"
          fillOpacity="0.22"
          stroke="var(--gp-status-ok)"
          strokeWidth="1.2"
        />
        <text
          x="50"
          y="84"
          textAnchor="middle"
          fontSize="10.5"
          fontWeight="600"
          fill="var(--gp-ink)"
        >
          2. Pravila gradnje
        </text>
      </g>

      {/* Connector 2 -> 3 */}
      <path
        d="M 232 44 L 246 44"
        stroke="var(--gp-line-control)"
        strokeWidth="1.5"
        strokeDasharray="3 2"
      />

      {/* Layer 3: Report & CAD Plan */}
      <g transform="translate(248, 12)">
        <rect
          x="26"
          y="4"
          width="52"
          height="62"
          rx="6"
          fill="var(--gp-surface)"
          stroke="var(--gp-accent)"
          strokeWidth="1.5"
        />
        <line
          x1="36"
          y1="18"
          x2="66"
          y2="18"
          stroke="var(--gp-accent)"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <line
          x1="36"
          y1="28"
          x2="68"
          y2="28"
          stroke="var(--gp-line-control)"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <line
          x1="36"
          y1="38"
          x2="60"
          y2="38"
          stroke="var(--gp-line-control)"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <circle cx="66" cy="52" r="6" fill="var(--gp-status-ok)" />
        <text
          x="52"
          y="92"
          textAnchor="middle"
          fontSize="10.5"
          fontWeight="600"
          fill="var(--gp-ink)"
        >
          3. Poročilo in načrt
        </text>
      </g>
    </svg>
  )
}
