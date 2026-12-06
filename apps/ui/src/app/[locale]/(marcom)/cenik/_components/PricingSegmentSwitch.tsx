import { Link } from "@/lib/navigation"

export function PricingSegmentSwitch({
  active,
}: {
  active: "zasebniki" | "podjetja"
}) {
  return (
    <div
      role="group"
      aria-label="Izbira cenika"
      className="gp-seg inline-flex flex-wrap justify-center gap-1 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-1 sm:rounded-full"
    >
      <Link
        href="/cenik/zasebniki"
        aria-current={active === "zasebniki" ? "page" : undefined}
        className={`rounded-full px-4 py-1.5 text-sm font-semibold ${
          active === "zasebniki"
            ? "bg-[var(--gp-surface)] text-[var(--gp-ink)] shadow-sm"
            : "text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
        }`}
      >
        Zasebniki (enkratno)
      </Link>
      <Link
        href="/cenik/podjetja"
        aria-current={active === "podjetja" ? "page" : undefined}
        className={`rounded-full px-4 py-1.5 text-sm font-semibold ${
          active === "podjetja"
            ? "bg-[var(--gp-surface)] text-[var(--gp-ink)] shadow-sm"
            : "text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
        }`}
      >
        Podjetja (naročnine in krediti)
      </Link>
    </div>
  )
}
