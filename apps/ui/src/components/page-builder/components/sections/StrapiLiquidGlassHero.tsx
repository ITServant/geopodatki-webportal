"use client"

import Image from "next/image"

import { LiquidGlassSection } from "@/components/glass/LiquidGlassSection"
import type { PageBuilderComponentProps } from "@/types/general"
import type { Data } from "@/types/strapi-compat"

export function StrapiLiquidGlassHero({
  component,
}: PageBuilderComponentProps & {
  component: Data.Component<"sections.liquid-glass-hero">
}) {
  const { title, subtitle, backgroundImage, cta, useLiquidRefraction } =
    component

  const backgroundSibling = backgroundImage ? (
    <Image
      src={backgroundImage.url}
      alt=""
      fill
      sizes="100vw"
      className="object-cover"
      crossOrigin="anonymous"
      unoptimized
    />
  ) : (
    <div className="from-brand-900/30 to-brand-800/30 h-full w-full bg-gradient-to-br via-transparent" />
  )

  return (
    <LiquidGlassSection
      enabled={useLiquidRefraction ?? true}
      backgroundSibling={backgroundSibling}
      className="min-h-[60vh] md:min-h-[80vh]"
    >
      <div className="glass-surface container mx-auto flex flex-col items-center justify-center px-4 py-24 text-center">
        {title ? (
          <h1 className="text-4xl font-bold tracking-tight text-white md:text-6xl">
            {title}
          </h1>
        ) : null}
        {subtitle ? (
          <p className="mt-4 max-w-2xl text-lg text-white/80 md:text-xl">
            {subtitle}
          </p>
        ) : null}
        {cta?.label ? (
          <a
            href={cta.href ?? "#"}
            className="mt-8 inline-block rounded-full bg-white/20 px-8 py-3 text-sm font-semibold text-white backdrop-blur-sm transition-colors hover:bg-white/30"
          >
            {cta.label}
          </a>
        ) : null}
      </div>
    </LiquidGlassSection>
  )
}

StrapiLiquidGlassHero.displayName = "StrapiLiquidGlassHero"

export default StrapiLiquidGlassHero
