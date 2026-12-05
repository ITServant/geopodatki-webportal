"use client"

import {
  PortalExecutiveHeader,
  type PortalLinkProps,
  PortalMobileNav,
  PwaInstallAction,
} from "@itservant/mod-admin-ui/shell"
import {
  BookOpen,
  Briefcase,
  FileText,
  Home,
  PlusCircle,
  Settings,
  ShieldCheck,
  Users,
} from "lucide-react"
import { type Locale, useTranslations } from "next-intl"
import type { ReactNode } from "react"

import LocaleSwitcher from "@/components/elementary/LocaleSwitcher"
import { ThemeToggle } from "@/components/elementary/ThemeToggle"
import { NavbarAuthSection } from "@/components/page-builder/single-types/navbar/NavbarAuthSection"
import { Link, usePathname } from "@/lib/navigation"
import {
  getStarterPortalNavigation,
  type StarterPortalIconKey,
} from "@/lib/portal-navigation"
import type { BetterAuthSessionWithStrapi } from "@/types/better-auth"

function NextIntlPortalLink({ href, ...rest }: PortalLinkProps) {
  return <Link href={href} {...rest} />
}

function renderStarterIcon(
  icon: StarterPortalIconKey,
  className = "size-4"
): ReactNode {
  switch (icon) {
    case "home":
      return <Home className={className} strokeWidth={1.6} />
    case "briefcase":
      return <Briefcase className={className} strokeWidth={1.6} />
    case "fileText":
      return <FileText className={className} strokeWidth={1.6} />
    case "settings":
      return <Settings className={className} strokeWidth={1.6} />
    case "shield":
      return <ShieldCheck className={className} strokeWidth={1.6} />
    case "users":
      return <Users className={className} strokeWidth={1.6} />
    case "bookOpen":
      return <BookOpen className={className} strokeWidth={1.6} />
    case "plusCircle":
      return <PlusCircle className={className} strokeWidth={1.6} />
  }
}

export interface PortalStarterShellProps {
  readonly locale: Locale
  readonly session?: BetterAuthSessionWithStrapi | null
  readonly role?: "member" | "admin"
  readonly children: ReactNode
}

export function PortalStarterShell({
  locale,
  session,
  role = "member",
  children,
}: PortalStarterShellProps) {
  const pathname = usePathname()
  const t = useTranslations("portalShell")

  const config = getStarterPortalNavigation(role, {
    roleMember: t("roles.member"),
    roleAdmin: t("roles.admin"),
    roleSubtitle: t("roles.subtitle"),
    overview: t("nav.overview"),
    workspace: t("nav.workspace"),
    documents: t("nav.documents"),
    guide: t("nav.guide"),
    adminGroup: t("nav.adminGroup"),
    users: t("nav.users"),
    settings: t("nav.settings"),
    newItem: t("nav.newItem"),
    sectionPortal: t("sections.portal"),
    sectionAdmin: t("sections.admin"),
  })

  return (
    <div className="bg-surface-page text-text-primary flex min-h-screen flex-col">
      <PortalExecutiveHeader
        config={config}
        pathname={pathname}
        LinkComponent={NextIntlPortalLink}
        renderIcon={renderStarterIcon}
        brandHref="/portal"
        navAriaLabel={t("aria.headerNav")}
        elevatedAuthAriaLabel={t("aria.elevatedAuth")}
        rightActionsSlot={
          <div className="flex items-center gap-1.5">
            <PwaInstallAction
              variant="compact"
              labels={{
                compactLabel: t("pwa.compactLabel"),
                compactTitle: t("pwa.compactTitle"),
              }}
            />
            <ThemeToggle />
            <LocaleSwitcher locale={locale} />
          </div>
        }
        userSlot={<NavbarAuthSection sessionSSR={session} />}
      />

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-6 pt-8 pb-24 md:px-12 md:pt-12 md:pb-10 2xl:max-w-[1600px]">
        {children}
      </main>

      <PortalMobileNav
        config={config}
        pathname={pathname}
        LinkComponent={NextIntlPortalLink}
        renderIcon={renderStarterIcon}
        labels={{
          navAriaLabel: t("aria.mobileNav"),
          moreLabel: t("mobile.more"),
          moreAriaLabel: t("aria.moreOptions"),
          sheetTitle: t("mobile.sheetTitle"),
          closeAriaLabel: t("aria.closeMenu"),
          elevatedAuthAriaLabel: t("aria.elevatedAuth"),
        }}
        accountSlot={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-text-muted font-mono text-[11px] tracking-wider uppercase">
                {t("mobile.accountTitle")}
              </p>
              <p className="text-text-primary truncate text-sm font-medium">
                {session?.user?.name ||
                  session?.user?.email ||
                  t("roles.member")}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <PwaInstallAction
                variant="compact"
                labels={{
                  compactLabel: t("pwa.compactLabel"),
                  compactTitle: t("pwa.compactTitle"),
                }}
              />
              <NavbarAuthSection sessionSSR={session} />
            </div>
          </div>
        }
      />
    </div>
  )
}
