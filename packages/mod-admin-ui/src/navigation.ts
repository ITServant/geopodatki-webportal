export interface PortalNavItem<TIcon = string> {
  readonly id: string
  readonly label: string
  readonly href: string
  readonly icon?: TIcon
  readonly matchPrefix?: boolean
  readonly requiresElevatedAuth?: boolean
  readonly badge?: string
}

export interface PortalNavGroup<TIcon = string> {
  readonly id: string
  readonly label: string
  readonly icon?: TIcon
  readonly items: readonly PortalNavItem<TIcon>[]
}

export type DesktopNavEntry<TIcon = string> =
  | { readonly kind: "link"; readonly item: PortalNavItem<TIcon> }
  | { readonly kind: "group"; readonly group: PortalNavGroup<TIcon> }

export interface MobileSheetSection<TIcon = string> {
  readonly id: string
  readonly title: string
  readonly items: readonly PortalNavItem<TIcon>[]
}

export interface PortalNavigationConfig<TIcon = string> {
  readonly roleLabel?: string
  readonly roleSubtitle?: string
  readonly desktopNav: readonly DesktopNavEntry<TIcon>[]
  readonly primaryCta?: PortalNavItem<TIcon>
  readonly mobileTabs: readonly PortalNavItem<TIcon>[]
  readonly mobileSheetSections: readonly MobileSheetSection<TIcon>[]
}

export function normalizePath(path: string): string {
  const withoutQuery = path.split("?", 1)[0] ?? path
  if (withoutQuery.length > 1 && withoutQuery.endsWith("/")) {
    return withoutQuery.slice(0, -1)
  }

  return withoutQuery
}

export function isPortalRouteActive<TIcon>(
  pathname: string,
  item: Pick<PortalNavItem<TIcon>, "href" | "matchPrefix">
): boolean {
  const current = normalizePath(pathname)
  const target = normalizePath(item.href)

  if (current === target) {
    return true
  }

  return Boolean(item.matchPrefix && current.startsWith(`${target}/`))
}

export function isPortalGroupActive<TIcon>(
  pathname: string,
  group: PortalNavGroup<TIcon>
): boolean {
  return group.items.some((item) => isPortalRouteActive(pathname, item))
}
