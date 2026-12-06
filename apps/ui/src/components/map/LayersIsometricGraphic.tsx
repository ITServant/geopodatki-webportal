export function LayersIsometricGraphic() {
  return (
    <svg
      viewBox="0 0 280 120"
      role="img"
      aria-label="Tri plasti pregleda nepremičnine: zemljišče, pravila gradnje in poročilo"
      className="h-auto w-full rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-2"
    >
      {/* Layer 1: Parcel & Boundaries */}
      <g transform="translate(26, 56)">
        <polygon
          points="56,0 112,24 56,48 0,24"
          fill="var(--gp-surface)"
          stroke="var(--gp-line-control)"
          strokeWidth="1.5"
        />
        <polygon
          points="56,12 88,26 56,40 24,26"
          fill="var(--gp-map-nrp-residential)"
          stroke="var(--gp-accent)"
          strokeWidth="1.5"
        />
        <text
          x="56"
          y="64"
          textAnchor="middle"
          fontSize="10"
          fontWeight="600"
          fill="var(--gp-ink)"
        >
          1. Zemljišče
        </text>
      </g>

      {/* Connector 1 -> 2 */}
      <path
        d="M 108 62 L 122 62"
        stroke="var(--gp-line-control)"
        strokeWidth="1.5"
        strokeDasharray="3 2"
      />

      {/* Layer 2: Zoning & Rules */}
      <g transform="translate(92, 34)">
        <polygon
          points="48,0 96,20 48,40 0,20"
          fill="var(--gp-surface)"
          stroke="var(--gp-status-ok)"
          strokeWidth="1.5"
        />
        <rect
          x="36"
          y="14"
          width="24"
          height="12"
          rx="2"
          fill="var(--gp-status-ok)"
          fillOpacity="0.22"
          stroke="var(--gp-status-ok)"
          strokeWidth="1.2"
        />
        <text
          x="48"
          y="58"
          textAnchor="middle"
          fontSize="10"
          fontWeight="600"
          fill="var(--gp-ink)"
        >
          2. Pravila gradnje
        </text>
      </g>

      {/* Connector 2 -> 3 */}
      <path
        d="M 176 54 L 190 54"
        stroke="var(--gp-line-control)"
        strokeWidth="1.5"
        strokeDasharray="3 2"
      />

      {/* Layer 3: Report & CAD Plan */}
      <g transform="translate(194, 24)">
        <rect
          x="8"
          y="6"
          width="52"
          height="62"
          rx="6"
          fill="var(--gp-surface)"
          stroke="var(--gp-accent)"
          strokeWidth="1.5"
        />
        <line
          x1="18"
          y1="20"
          x2="48"
          y2="20"
          stroke="var(--gp-accent)"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <line
          x1="18"
          y1="30"
          x2="50"
          y2="30"
          stroke="var(--gp-line-control)"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <line
          x1="18"
          y1="40"
          x2="42"
          y2="40"
          stroke="var(--gp-line-control)"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <circle cx="48" cy="54" r="6" fill="var(--gp-status-ok)" />
        <text
          x="34"
          y="84"
          textAnchor="middle"
          fontSize="10"
          fontWeight="600"
          fill="var(--gp-ink)"
        >
          3. Poročilo in načrt
        </text>
      </g>
    </svg>
  )
}
