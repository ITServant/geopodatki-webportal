import "server-only"

import { GlassCard, GlassCardContent } from "@/components/glass/GlassCard"
import { GlassSection } from "@/components/glass/GlassSection"
import { StrapiBasicImage } from "@/components/page-builder/components/utilities/StrapiBasicImage"
import StrapiLink from "@/components/page-builder/components/utilities/StrapiLink"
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

export function StrapiGlassCardSection({
  component,
}: PageBuilderComponentProps & {
  component: Data.Component<"sections.glass-card-section">
}) {
  const { title, subtitle, cards, backgroundVariant } = component

  return (
    <GlassSection
      variant={backgroundVariantMap[backgroundVariant ?? "none"] ?? "purple"}
    >
      <div className="mb-12 text-center">
        <h2 className="mb-4 text-4xl font-bold">{title}</h2>
        {subtitle && (
          <p className="text-muted-foreground mx-auto max-w-2xl text-lg">
            {subtitle}
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 gap-8 md:grid-cols-2 lg:grid-cols-3">
        {cards?.map((card) => (
          <GlassCard key={card.id} className="p-6">
            {card.icon && (
              <StrapiBasicImage
                component={card.icon}
                className="mb-4 h-12 w-12"
              />
            )}
            <GlassCardContent>
              <h3 className="mb-2 text-xl font-semibold">{card.title}</h3>
              {card.description && (
                <p className="text-muted-foreground">{card.description}</p>
              )}
              {card.link && (
                <StrapiLink
                  component={card.link}
                  className="mt-4 inline-block"
                />
              )}
            </GlassCardContent>
          </GlassCard>
        ))}
      </div>
    </GlassSection>
  )
}

StrapiGlassCardSection.displayName = "StrapiGlassCardSection"

export default StrapiGlassCardSection
