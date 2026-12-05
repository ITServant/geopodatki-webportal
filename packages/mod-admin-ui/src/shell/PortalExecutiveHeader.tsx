"use client"

import * as DropdownMenuPrimitive from "@radix-ui/react-dropdown-menu"
import { ChevronDown, Lock } from "lucide-react"
import type { ReactNode } from "react"

import {
  isPortalGroupActive,
  isPortalRouteActive,
  type PortalNavigationConfig,
} from "../navigation.js"
import { DefaultPortalLink, type PortalLinkComponent } from "./types.js"

export interface PortalExecutiveHeaderProps<TIcon = string> {
  readonly config: PortalNavigationConfig<TIcon>
  readonly pathname: string
  readonly LinkComponent?: PortalLinkComponent
  readonly renderIcon?: (icon: TIcon, className?: string) => ReactNode
  readonly brandHref?: string
  readonly brandSlot?: ReactNode
  readonly roleBadgeSlot?: ReactNode
  readonly rightActionsSlot?: ReactNode
  readonly userSlot?: ReactNode
  readonly navAriaLabel?: string
  readonly elevatedAuthAriaLabel?: string
  readonly className?: string
}

/**
 * Sticky glassmorphic executive header supporting both flat links and grouped
 * Radix dropdown menus, plus injectable brand, role, action, and user slots.
 */
export function PortalExecutiveHeader<TIcon = string>({
  config,
  pathname,
  LinkComponent = DefaultPortalLink,
  renderIcon,
  brandHref = "/",
  brandSlot,
  roleBadgeSlot,
  rightActionsSlot,
  userSlot,
  navAriaLabel = "Portal navigation",
  elevatedAuthAriaLabel = "Requires elevated authentication",
  className = "",
}: PortalExecutiveHeaderProps<TIcon>) {
  return (
    <header
      className={`border-hairline bg-surface-page/88 sticky top-0 z-40 border-b backdrop-blur-xl ${className}`.trim()}
    >
      <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6 md:h-16 md:px-10 2xl:max-w-[1600px]">
        <div className="flex items-center gap-3">
          <LinkComponent
            href={brandHref}
            className="flex shrink-0 items-center"
          >
            {brandSlot ?? (
              <span className="text-text-primary text-sm font-semibold tracking-tight">
                Portal
              </span>
            )}
          </LinkComponent>

          {roleBadgeSlot ??
            (config.roleLabel ? (
              <span className="border-gold-hairline bg-surface-raised text-accent-brand hidden rounded-full border px-2.5 py-0.5 font-mono text-[10px] tracking-wider uppercase sm:inline-flex">
                {config.roleLabel}
              </span>
            ) : null)}
        </div>

        <nav
          aria-label={navAriaLabel}
          className="hidden items-center gap-1 md:flex"
        >
          {config.desktopNav.map((entry) => {
            if (entry.kind === "link") {
              const { item } = entry
              const active = isPortalRouteActive(pathname, item)

              return (
                <LinkComponent
                  key={item.id}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? "border-gold-hairline bg-surface-raised text-accent-brand"
                      : "text-text-secondary hover:bg-surface-raised/70 hover:text-text-primary border-transparent"
                  }`}
                >
                  {item.icon !== undefined && renderIcon
                    ? renderIcon(item.icon, "size-3.5 shrink-0")
                    : null}
                  <span>{item.label}</span>
                  {item.requiresElevatedAuth ? (
                    <Lock
                      className="text-accent-brand/80 size-3"
                      aria-label={elevatedAuthAriaLabel}
                    />
                  ) : null}
                </LinkComponent>
              )
            }

            const { group } = entry
            const groupActive = isPortalGroupActive(pathname, group)

            return (
              <DropdownMenuPrimitive.Root key={group.id}>
                <DropdownMenuPrimitive.Trigger asChild>
                  <button
                    type="button"
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                      groupActive
                        ? "border-gold-hairline bg-surface-raised text-accent-brand"
                        : "text-text-secondary hover:bg-surface-raised/70 hover:text-text-primary border-transparent"
                    }`}
                  >
                    {group.icon !== undefined && renderIcon
                      ? renderIcon(group.icon, "size-3.5 shrink-0")
                      : null}
                    <span>{group.label}</span>
                    <ChevronDown
                      className="size-3.5 opacity-70"
                      aria-hidden="true"
                    />
                  </button>
                </DropdownMenuPrimitive.Trigger>
                <DropdownMenuPrimitive.Portal>
                  <DropdownMenuPrimitive.Content
                    align="start"
                    sideOffset={8}
                    className="border-hairline bg-surface-page/95 z-50 w-56 rounded-xl border p-1.5 shadow-2xl backdrop-blur-xl"
                  >
                    {group.items.map((item) => {
                      const active = isPortalRouteActive(pathname, item)

                      return (
                        <DropdownMenuPrimitive.Item key={item.id} asChild>
                          <LinkComponent
                            href={item.href}
                            aria-current={active ? "page" : undefined}
                            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors outline-none ${
                              active
                                ? "bg-surface-raised text-accent-brand"
                                : "text-text-secondary hover:bg-surface-raised/80 hover:text-text-primary"
                            }`}
                          >
                            {item.icon !== undefined && renderIcon
                              ? renderIcon(item.icon, "size-3.5 shrink-0")
                              : null}
                            <span>{item.label}</span>
                          </LinkComponent>
                        </DropdownMenuPrimitive.Item>
                      )
                    })}
                  </DropdownMenuPrimitive.Content>
                </DropdownMenuPrimitive.Portal>
              </DropdownMenuPrimitive.Root>
            )
          })}
        </nav>

        <div className="flex items-center gap-2 sm:gap-3">
          {rightActionsSlot}

          {config.primaryCta ? (
            <LinkComponent
              href={config.primaryCta.href}
              className="border-gold-hairline bg-accent-brand text-surface-page inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-opacity hover:opacity-90"
            >
              {config.primaryCta.icon !== undefined && renderIcon
                ? renderIcon(config.primaryCta.icon, "size-3.5 shrink-0")
                : null}
              <span className="hidden sm:inline">
                {config.primaryCta.label}
              </span>
            </LinkComponent>
          ) : null}

          {userSlot}
        </div>
      </div>
    </header>
  )
}
