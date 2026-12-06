"use client"

import { InteractiveGlassHero } from "@/components/glass/InteractiveGlassHero"
import type { PageBuilderComponentProps } from "@/types/general"
import type { Data } from "@/types/strapi-compat"

export function StrapiGlassHero({
  component,
}: PageBuilderComponentProps & {
  component: Data.Component<"sections.glass-hero">
}) {
  const {
    title,
    subtitle,
    description,
    primaryLink,
    secondaryLink,
    backgroundImage,
    variant,
    badges,
    glassPanels,
  } = component

  return (
    <InteractiveGlassHero
      title={title ?? ""}
      subtitle={subtitle ?? null}
      description={description ?? null}
      primaryLink={
        primaryLink?.label
          ? {
              label: primaryLink.label,
              href: primaryLink.href ?? undefined,
            }
          : null
      }
      secondaryLink={
        secondaryLink?.label
          ? {
              label: secondaryLink.label,
              href: secondaryLink.href ?? undefined,
            }
          : null
      }
      backgroundImage={backgroundImage ? { url: backgroundImage.url } : null}
      variant={variant ?? "purple"}
      badges={(badges ?? []).map((badge) => ({
        id: String(badge.id),
        label: badge.label ?? "",
        icon: badge.icon ? { url: badge.icon.url } : null,
      }))}
      glassPanels={(glassPanels ?? []).map((panel) => ({
        id: String(panel.id),
        title: panel.title ?? "",
        description: panel.description ?? null,
        icon: panel.icon ? { url: panel.icon.url } : null,
        blurLevel: panel.blurLevel ?? undefined,
      }))}
    />
  )
}

StrapiGlassHero.displayName = "StrapiGlassHero"

export default StrapiGlassHero
