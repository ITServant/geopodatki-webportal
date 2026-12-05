import { PwaInstallAction } from "@itservant/mod-admin-ui/shell"
import { notFound } from "next/navigation"
import { getTranslations, setRequestLocale } from "next-intl/server"

import { isValidLocale } from "@/lib/navigation"

export default async function PortalOverviewPage({
  params,
}: {
  readonly params: Promise<{ locale: string }>
}) {
  const { locale } = await params

  if (!isValidLocale(locale)) {
    notFound()
  }

  setRequestLocale(locale)

  const t = await getTranslations("portalShell")

  return (
    <div className="space-y-8">
      <header className="space-y-2">
        <p className="text-accent-brand font-mono text-xs tracking-widest uppercase">
          {t("roles.subtitle")}
        </p>
        <h1 className="text-text-primary text-3xl font-semibold tracking-tight">
          {t("nav.overview")}
        </h1>
      </header>

      <PwaInstallAction
        variant="card"
        labels={{
          eyebrow: t("pwa.eyebrow"),
          title: t("pwa.title"),
          promptDescription: t("pwa.promptDescription"),
          iosDescriptionPrefix: t("pwa.iosDescriptionPrefix"),
          iosShareLabel: t("pwa.iosShareLabel"),
          iosAddHomeLabel: t("pwa.iosAddHomeLabel"),
          fallbackChromePrefix: t("pwa.fallbackChromePrefix"),
          fallbackChromeAction: t("pwa.fallbackChromeAction"),
          fallbackIosPrefix: t("pwa.fallbackIosPrefix"),
          fallbackIosAction: t("pwa.fallbackIosAction"),
          installButtonLabel: t("pwa.installButtonLabel"),
        }}
      />
    </div>
  )
}
