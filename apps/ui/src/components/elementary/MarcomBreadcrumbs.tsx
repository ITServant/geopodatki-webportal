import { ArrowLeft } from "lucide-react"

import { Link } from "@/lib/navigation"

export interface MarcomBreadcrumbItem {
  label: string
  href?: string
}

export function MarcomBreadcrumbs({
  items,
  backHref = "/",
  backLabel = "Nazaj na zemljevid",
}: {
  items: readonly MarcomBreadcrumbItem[]
  backHref?: string
  backLabel?: string
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
      <nav
        aria-label="Drobtinice"
        className="flex flex-wrap items-center gap-2 text-xs text-[var(--gp-ink-muted)]"
      >
        {items.map((item, idx) => (
          <span key={item.label} className="inline-flex items-center gap-2">
            {idx > 0 ? <span aria-hidden="true">/</span> : null}
            {item.href ? (
              <Link
                href={item.href}
                className="transition hover:text-[var(--gp-accent)]"
              >
                {item.label}
              </Link>
            ) : (
              <span className="font-semibold text-[var(--gp-ink)]">
                {item.label}
              </span>
            )}
          </span>
        ))}
      </nav>

      <Link
        href={backHref}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--gp-accent)] hover:underline"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        {backLabel}
      </Link>
    </div>
  )
}
