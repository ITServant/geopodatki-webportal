"use client"

import * as DialogPrimitive from "@radix-ui/react-dialog"
import { Lock, MoreHorizontal, X } from "lucide-react"
import { type ReactNode, useState } from "react"

import {
  isPortalRouteActive,
  type PortalNavigationConfig,
} from "../navigation.js"
import { DefaultPortalLink, type PortalLinkComponent } from "./types.js"

export interface PortalMobileNavLabels {
  readonly navAriaLabel?: string
  readonly moreLabel?: string
  readonly moreAriaLabel?: string
  readonly sheetTitle?: string
  readonly closeAriaLabel?: string
  readonly elevatedAuthAriaLabel?: string
}

export interface PortalMobileNavProps<TIcon = string> {
  readonly config: PortalNavigationConfig<TIcon>
  readonly pathname: string
  readonly LinkComponent?: PortalLinkComponent
  readonly renderIcon?: (icon: TIcon, className?: string) => ReactNode
  readonly accountSlot?: ReactNode
  readonly labels?: PortalMobileNavLabels
}

/**
 * Mobile PWA bottom tab bar with safe-area-inset padding and a Radix Dialog
 * slide-up "More" sheet that auto-closes on route changes.
 */
export function PortalMobileNav<TIcon = string>({
  config,
  pathname,
  LinkComponent = DefaultPortalLink,
  renderIcon,
  accountSlot,
  labels,
}: PortalMobileNavProps<TIcon>) {
  const [openedAtPath, setOpenedAtPath] = useState<string | null>(null)
  const sheetOpen = openedAtPath !== null && openedAtPath === pathname

  const navAriaLabel = labels?.navAriaLabel ?? "Mobile portal navigation"
  const moreLabel = labels?.moreLabel ?? "More"
  const moreAriaLabel = labels?.moreAriaLabel ?? "More options"
  const sheetTitle = labels?.sheetTitle ?? "Navigation"
  const closeAriaLabel = labels?.closeAriaLabel ?? "Close menu"
  const elevatedAuthAriaLabel =
    labels?.elevatedAuthAriaLabel ?? "Requires elevated authentication"

  const tabHrefs = new Set(config.mobileTabs.map((tab) => tab.href))
  const isOverflowRouteActive = config.mobileSheetSections.some((section) =>
    section.items.some(
      (item) => !tabHrefs.has(item.href) && isPortalRouteActive(pathname, item)
    )
  )

  return (
    <DialogPrimitive.Root
      open={sheetOpen}
      onOpenChange={(nextOpen) => setOpenedAtPath(nextOpen ? pathname : null)}
    >
      <nav
        aria-label={navAriaLabel}
        className="border-hairline bg-surface-page/90 fixed inset-x-0 bottom-0 z-50 border-t pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden"
      >
        <div
          className="grid items-stretch"
          style={{
            gridTemplateColumns: `repeat(${config.mobileTabs.length + 1}, minmax(0, 1fr))`,
          }}
        >
          {config.mobileTabs.map((item) => {
            const active = isPortalRouteActive(pathname, item)

            return (
              <LinkComponent
                key={item.id}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`relative flex min-h-[58px] flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-medium transition-colors ${
                  active
                    ? "text-accent-brand"
                    : "text-text-muted hover:text-text-primary"
                }`}
              >
                {active ? (
                  <span
                    aria-hidden="true"
                    className="bg-accent-brand absolute top-0 h-[2px] w-8 rounded-full"
                  />
                ) : null}
                <span className="relative flex items-center justify-center">
                  {item.icon !== undefined && renderIcon
                    ? renderIcon(item.icon, "size-5")
                    : null}
                  {item.requiresElevatedAuth ? (
                    <Lock
                      className="text-accent-brand absolute -top-1 -right-2 size-2.5"
                      aria-label={elevatedAuthAriaLabel}
                    />
                  ) : null}
                </span>
                <span className="max-w-full truncate leading-none">
                  {item.label}
                </span>
              </LinkComponent>
            )
          })}

          <DialogPrimitive.Trigger asChild>
            <button
              type="button"
              aria-label={moreAriaLabel}
              className={`relative flex min-h-[58px] cursor-pointer flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-medium transition-colors ${
                sheetOpen || isOverflowRouteActive
                  ? "text-accent-brand"
                  : "text-text-muted hover:text-text-primary"
              }`}
            >
              {sheetOpen || isOverflowRouteActive ? (
                <span
                  aria-hidden="true"
                  className="bg-accent-brand absolute top-0 h-[2px] w-8 rounded-full"
                />
              ) : null}
              <MoreHorizontal className="size-5" aria-hidden="true" />
              <span className="leading-none">{moreLabel}</span>
            </button>
          </DialogPrimitive.Trigger>
        </div>
      </nav>

      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/65 backdrop-blur-sm md:hidden" />
        <DialogPrimitive.Content className="border-hairline bg-surface-page/95 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom fixed inset-x-0 bottom-0 z-50 flex max-h-[85svh] flex-col rounded-t-2xl border-t pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl backdrop-blur-2xl duration-200 md:hidden">
          <div className="flex justify-center pt-3 pb-1">
            <span
              aria-hidden="true"
              className="bg-text-muted/35 h-1 w-10 rounded-full"
            />
          </div>

          <div className="border-hairline flex items-center justify-between border-b px-5 py-3">
            <div>
              <DialogPrimitive.Title className="text-text-primary text-lg font-medium">
                {sheetTitle}
              </DialogPrimitive.Title>
              {config.roleSubtitle ? (
                <DialogPrimitive.Description className="text-text-muted text-xs">
                  {config.roleSubtitle}
                </DialogPrimitive.Description>
              ) : (
                <DialogPrimitive.Description className="sr-only">
                  {sheetTitle}
                </DialogPrimitive.Description>
              )}
            </div>
            <DialogPrimitive.Close
              aria-label={closeAriaLabel}
              className="border-hairline bg-surface-raised text-text-secondary hover:text-text-primary inline-flex size-9 cursor-pointer items-center justify-center rounded-full border transition-colors"
            >
              <X className="size-4" />
            </DialogPrimitive.Close>
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-4">
            {config.mobileSheetSections.map((section) => (
              <div key={section.id} className="space-y-2">
                <p className="text-text-muted px-1 font-mono text-[11px] tracking-wider uppercase">
                  {section.title}
                </p>
                <div className="border-hairline bg-surface-raised/60 divide-hairline divide-y overflow-hidden rounded-xl border">
                  {section.items.map((item) => {
                    const active = isPortalRouteActive(pathname, item)

                    return (
                      <LinkComponent
                        key={item.id}
                        href={item.href}
                        aria-current={active ? "page" : undefined}
                        onClick={() => setOpenedAtPath(null)}
                        className={`flex min-h-[48px] items-center justify-between gap-3 px-4 py-3 text-sm transition-colors ${
                          active
                            ? "bg-surface-overlay/80 text-accent-brand font-medium"
                            : "text-text-primary hover:bg-surface-overlay/40"
                        }`}
                      >
                        <span className="flex items-center gap-3">
                          {item.icon !== undefined && renderIcon
                            ? renderIcon(item.icon, "size-4 shrink-0")
                            : null}
                          <span>{item.label}</span>
                        </span>
                        {item.requiresElevatedAuth ? (
                          <Lock
                            className="text-accent-brand/80 size-3.5 shrink-0"
                            aria-label={elevatedAuthAriaLabel}
                          />
                        ) : null}
                      </LinkComponent>
                    )
                  })}
                </div>
              </div>
            ))}

            {accountSlot ? (
              <div className="border-hairline bg-surface-raised/60 space-y-3 rounded-xl border p-4">
                {accountSlot}
              </div>
            ) : null}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
