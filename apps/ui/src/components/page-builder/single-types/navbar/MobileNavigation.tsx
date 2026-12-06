"use client"

import { AnimatePresence, motion } from "framer-motion"
import { ChevronLeft, ChevronRight, X } from "lucide-react"
import { useTranslations, type Locale } from "next-intl"
import { useState } from "react"

import LocaleSwitcher from "@/components/elementary/LocaleSwitcher"
import StrapiLink from "@/components/page-builder/components/utilities/StrapiLink"
import { NavbarAuthSection } from "@/components/page-builder/single-types/navbar/NavbarAuthSection"
import Typography from "@/components/typography"
import { Button } from "@/components/ui/button"
import { drawerOverlay, drawerPanel } from "@/lib/motion"
import type { BetterAuthSessionWithStrapi } from "@/types/better-auth"
import type { Data } from "@/types/strapi-compat"

interface MobileNavigationProps {
  isOpen: boolean
  setOpen: (open: boolean) => void
  primaryButtons?: Data.ContentType<"api::navbar.navbar">["primaryButtons"]
  navbarItems?: Data.ContentType<"api::navbar.navbar">["navbarItems"]
  session?: BetterAuthSessionWithStrapi | null
  locale?: Locale
}

export function MobileNavigation({
  navbarItems,
  primaryButtons,
  isOpen,
  setOpen,
  session,
  locale,
}: MobileNavigationProps) {
  const t = useTranslations("general")
  const [activeItem, setActiveItem] =
    useState<Data.Component<"layout.navbar-item"> | null>(null)

  if (!navbarItems?.length) return null

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Overlay backdrop */}
          <motion.div
            key="mobile-nav-overlay"
            variants={drawerOverlay}
            initial="closed"
            animate="open"
            exit="closed"
            onClick={() => {
              setActiveItem(null)
              setOpen(false)
            }}
            className="fixed inset-0 z-40 bg-black/40 backdrop-blur-sm lg:hidden"
          />

          {/* Drawer panel */}
          <motion.nav
            key="mobile-nav-panel"
            variants={drawerPanel}
            initial="closed"
            animate="open"
            exit="closed"
            className="bg-background fixed inset-y-0 right-0 z-50 flex w-full max-w-sm flex-1 flex-col shadow-2xl lg:hidden"
          >
            <div className="relative flex h-16 items-center border-b px-6">
              {/* Back */}
              {activeItem ? (
                <Button variant="ghost" onClick={() => setActiveItem(null)}>
                  <ChevronLeft className="h-4 w-4" />
                  {t("back")}
                </Button>
              ) : (
                <span />
              )}

              {/* Center label */}
              <Typography className="absolute left-1/2 -translate-x-1/2">
                {activeItem?.label}
              </Typography>

              {/* Close */}
              <Button
                variant="ghost"
                onClick={() => {
                  setActiveItem(null)
                  setOpen(false)
                }}
                className="ml-auto"
                aria-label="Close menu"
              >
                <X className="h-5 w-5" />
              </Button>
            </div>

            {/* CONTENT */}
            <div className="flex flex-col divide-y overflow-y-auto">
              {!activeItem &&
                navbarItems.map((item) => {
                  const hasChildren = !!item.categoryItems?.length

                  return (
                    <div key={item.id}>
                      {item.isCategoryLink && item.link ? (
                        <StrapiLink
                          component={{ ...item.link }}
                          onClick={() => setOpen(false)}
                          className="flex min-h-17 w-full items-center justify-between px-6 py-5 text-lg"
                        >
                          {item.link.label}
                        </StrapiLink>
                      ) : hasChildren ? (
                        <Button
                          variant="ghost"
                          onClick={() => setActiveItem(item)}
                          className="flex h-17 w-full items-center justify-between px-6 py-5 text-lg"
                        >
                          {item.label}
                          <ChevronRight className="mx-2.5 flex size-5 shrink-0" />
                        </Button>
                      ) : (
                        <Typography className="px-6 py-5 text-lg">
                          {item.label}
                        </Typography>
                      )}
                    </div>
                  )
                })}

              {/* SUB MENU */}
              {activeItem &&
                activeItem.categoryItems?.map((subItem) => (
                  <StrapiLink
                    key={subItem.id}
                    component={subItem}
                    onClick={() => setOpen(false)}
                    className="flex min-h-18 w-full items-center justify-between px-6 py-5 text-lg"
                  />
                ))}
            </div>
            {/* FOOTER */}
            <div className="mt-auto space-y-4 border-t px-6 py-4">
              {/* Auth + Locale */}
              {/* TO DO: these components should be changed to mobile view in the future */}
              <div className="flex w-full items-center justify-between gap-2">
                <NavbarAuthSection sessionSSR={session} />
                {locale ? <LocaleSwitcher locale={locale} /> : null}
              </div>
              {primaryButtons?.length ? (
                <div className="space-y-2">
                  {primaryButtons.map((button) => (
                    <StrapiLink
                      key={button.id}
                      component={button}
                      onClick={() => setOpen(false)}
                      className="w-full"
                    />
                  ))}
                </div>
              ) : null}
            </div>
          </motion.nav>
        </>
      )}
    </AnimatePresence>
  )
}
