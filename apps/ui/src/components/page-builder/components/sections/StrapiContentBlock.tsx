import "server-only"

import CkEditorRenderer from "@/components/elementary/ck-editor"
import { Container } from "@/components/elementary/Container"
import { GlassCard } from "@/components/glass/GlassCard"
import { StrapiBasicImage } from "@/components/page-builder/components/utilities/StrapiBasicImage"
import StrapiLink from "@/components/page-builder/components/utilities/StrapiLink"
import { cn } from "@/lib/styles"
import type { PageBuilderComponentProps } from "@/types/general"
import type { Data } from "@/types/strapi-compat"

export function StrapiContentBlock({
  component,
}: PageBuilderComponentProps & {
  component: Data.Component<"sections.content-block">
}) {
  const { title, content, image, imagePosition, cta, glassmorphism } = component

  const contentElement = (
    <div
      className={cn(
        "flex flex-col gap-8",
        imagePosition === "left" && "lg:flex-row-reverse",
        imagePosition === "right" && "lg:flex-row",
        imagePosition === "top" && "flex-col"
      )}
    >
      <div className="flex-1">
        <h2 className="mb-6 text-3xl font-bold">{title}</h2>
        {content && (
          <div className="prose dark:prose-invert max-w-none">
            <CkEditorRenderer htmlContent={content} />
          </div>
        )}
        {cta && <StrapiLink component={cta} className="mt-6 inline-block" />}
      </div>

      {image && (
        <div className="flex-1">
          <StrapiBasicImage component={image} className="rounded-xl" />
        </div>
      )}
    </div>
  )

  if (glassmorphism) {
    return (
      <Container className="py-16 md:py-24">
        <GlassCard className="p-8 md:p-12">{contentElement}</GlassCard>
      </Container>
    )
  }

  return <Container className="py-16 md:py-24">{contentElement}</Container>
}

StrapiContentBlock.displayName = "StrapiContentBlock"

export default StrapiContentBlock
