import type { PortalNavigationConfig } from "@itservant/mod-admin-ui/navigation"

export type StarterPortalIconKey =
  | "home"
  | "briefcase"
  | "fileText"
  | "settings"
  | "shield"
  | "users"
  | "bookOpen"
  | "plusCircle"

export interface StarterPortalNavLabels {
  readonly roleMember: string
  readonly roleAdmin: string
  readonly roleSubtitle: string
  readonly overview: string
  readonly workspace: string
  readonly documents: string
  readonly guide: string
  readonly adminGroup: string
  readonly users: string
  readonly settings: string
  readonly newItem: string
  readonly sectionPortal: string
  readonly sectionAdmin: string
}

export function getStarterPortalNavigation(
  role: "member" | "admin",
  labels: StarterPortalNavLabels
): PortalNavigationConfig<StarterPortalIconKey> {
  const overviewItem = {
    id: "overview",
    label: labels.overview,
    href: "/portal",
    icon: "home" as const,
    matchPrefix: false,
  }

  const workspaceItem = {
    id: "workspace",
    label: labels.workspace,
    href: "/portal/workspace",
    icon: "briefcase" as const,
    matchPrefix: true,
  }

  const documentsItem = {
    id: "documents",
    label: labels.documents,
    href: "/portal/documents",
    icon: "fileText" as const,
    matchPrefix: true,
  }

  const guideItem = {
    id: "guide",
    label: labels.guide,
    href: "/portal/guide",
    icon: "bookOpen" as const,
    matchPrefix: true,
  }

  const usersItem = {
    id: "admin-users",
    label: labels.users,
    href: "/portal/admin/users",
    icon: "users" as const,
    matchPrefix: true,
  }

  const settingsItem = {
    id: "admin-settings",
    label: labels.settings,
    href: "/portal/admin/settings",
    icon: "settings" as const,
    matchPrefix: true,
    requiresElevatedAuth: true,
  }

  if (role === "admin") {
    return {
      roleLabel: labels.roleAdmin,
      roleSubtitle: labels.roleSubtitle,
      desktopNav: [
        { kind: "link", item: overviewItem },
        { kind: "link", item: workspaceItem },
        { kind: "link", item: documentsItem },
        {
          kind: "group",
          group: {
            id: "admin",
            label: labels.adminGroup,
            icon: "shield",
            items: [usersItem, settingsItem],
          },
        },
        { kind: "link", item: guideItem },
      ],
      primaryCta: {
        id: "new-item",
        label: labels.newItem,
        href: "/portal/workspace?new=1",
        icon: "plusCircle",
      },
      mobileTabs: [overviewItem, workspaceItem, documentsItem],
      mobileSheetSections: [
        {
          id: "portal",
          title: labels.sectionPortal,
          items: [overviewItem, workspaceItem, documentsItem, guideItem],
        },
        {
          id: "admin",
          title: labels.sectionAdmin,
          items: [usersItem, settingsItem],
        },
      ],
    }
  }

  return {
    roleLabel: labels.roleMember,
    roleSubtitle: labels.roleSubtitle,
    desktopNav: [
      { kind: "link", item: overviewItem },
      { kind: "link", item: workspaceItem },
      { kind: "link", item: documentsItem },
      { kind: "link", item: guideItem },
    ],
    mobileTabs: [overviewItem, workspaceItem, documentsItem],
    mobileSheetSections: [
      {
        id: "portal",
        title: labels.sectionPortal,
        items: [overviewItem, workspaceItem, documentsItem, guideItem],
      },
    ],
  }
}
