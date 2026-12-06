import StrapiContactForm from "@/components/page-builder/components/forms/StrapiContactForm"
import StrapiNewsletterForm from "@/components/page-builder/components/forms/StrapiNewsletterForm"
import StrapiAnimatedLogoRow from "@/components/page-builder/components/sections/StrapiAnimatedLogoRow"
import StrapiBentoGrid from "@/components/page-builder/components/sections/StrapiBentoGrid"
import StrapiCarousel from "@/components/page-builder/components/sections/StrapiCarousel"
import StrapiContentBlock from "@/components/page-builder/components/sections/StrapiContentBlock"
import StrapiCTABanner from "@/components/page-builder/components/sections/StrapiCTABanner"
import StrapiFaq from "@/components/page-builder/components/sections/StrapiFaq"
import { StrapiFeaturesList } from "@/components/page-builder/components/sections/StrapiFeaturesList"
import { StrapiStatistics } from "@/components/page-builder/components/sections/StrapiFigures"
import StrapiGlassCardSection from "@/components/page-builder/components/sections/StrapiGlassCardSection"
import StrapiGlassHero from "@/components/page-builder/components/sections/StrapiGlassHero"
import StrapiHeadingWithCTAButton from "@/components/page-builder/components/sections/StrapiHeadingWithCTAButton"
import StrapiHero from "@/components/page-builder/components/sections/StrapiHero"
import StrapiImageWithCTAButton from "@/components/page-builder/components/sections/StrapiImageWithCTAButton"
import StrapiLiquidGlassHero from "@/components/page-builder/components/sections/StrapiLiquidGlassHero"
import StrapiCkEditorContent from "@/components/page-builder/components/utilities/StrapiCkEditorContent"
import { StrapiTipTapEditorClient } from "@/components/page-builder/components/utilities/StrapiTipTapEditorClient"
import type { UID } from "@/types/strapi-compat"

/**
 * Mapping of Strapi Component UID to React Component
 *
 * Consider improving dynamic/lazy loading of these components to reduce bundle size.
 */
export const PageContentComponents: Partial<
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- generic component map requires any for varying prop types
  Record<UID.Component, React.ComponentType<any>>
> = {
  // elements, seo-utilities, utilities
  // They are usually rendered or used deep inside other components or handlers
  // Add them here if they can be used on Page content level
  "utilities.ck-editor-content": StrapiCkEditorContent,
  "utilities.ck-editor-text": StrapiCkEditorContent,
  "utilities.tip-tap-rich-text": StrapiTipTapEditorClient,

  // Sections
  "sections.animated-logo-row": StrapiAnimatedLogoRow,
  "sections.bento-grid": StrapiBentoGrid,
  "sections.faq": StrapiFaq,
  "sections.carousel": StrapiCarousel,
  "sections.content-block": StrapiContentBlock,
  "sections.glass-card-section": StrapiGlassCardSection,
  "sections.heading-with-cta-button": StrapiHeadingWithCTAButton,
  "sections.glass-hero": StrapiGlassHero,
  "sections.hero": StrapiHero,
  "sections.liquid-glass-hero": StrapiLiquidGlassHero,
  "sections.image-with-cta-button": StrapiImageWithCTAButton,
  "sections.statistics": StrapiStatistics,
  "sections.features-list": StrapiFeaturesList,
  "sections.cta-banner": StrapiCTABanner,

  // Forms
  "forms.contact-form": StrapiContactForm,
  "forms.newsletter-form": StrapiNewsletterForm,

  // Add more components here
}
