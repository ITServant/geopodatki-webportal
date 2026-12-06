"use client"

import { BentoGrid } from "@/components/glass/BentoGrid"
import { GlassSection } from "@/components/glass/GlassSection"
import type { PageBuilderComponentProps } from "@/types/general"
import type { Data } from "@/types/strapi-compat"

const backgroundVariantMap: Record<
  string,
  "purple" | "blue" | "teal" | "none"
> = {
  light: "none",
  dark: "none",
  "gradient-purple": "purple",
  "gradient-blue": "blue",
  none: "none",
}

export function StrapiBentoGrid({
  component,
}: PageBuilderComponentProps & {
  component: Data.Component<"sections.bento-grid">
}) {
  const { title, subtitle, items, backgroundVariant } = component

  const bentoItems = (items ?? []).map((item) => ({
    id: String(item.id),
    title: item.title ?? "",
    description: item.description ?? null,
    image: item.image ? { url: item.image.url } : null,
    colSpan: item.colSpan ?? "1",
    rowSpan: item.rowSpan ?? "1",
    variant: item.variant ?? ("default" as const),
  }))

  const variant = backgroundVariantMap[backgroundVariant ?? "none"] ?? "none"

  if (variant === "none") {
    return (
      <BentoGrid title={title ?? ""} subtitle={subtitle} items={bentoItems} />
    )
  }

  return (
    <GlassSection variant={variant}>
      <BentoGrid
        title={title ?? ""}
        subtitle={subtitle}
        items={bentoItems}
        className="px-0"
      />
    </GlassSection>
  )
}

StrapiBentoGrid.displayName = "StrapiBentoGrid"

export default StrapiBentoGrid
