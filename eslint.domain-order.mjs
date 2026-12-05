/**
 * Gate S1: Domain & App-Shell Isolation (`eslint.domain-order.mjs`)
 *
 * Enforces:
 * 1. Static workspace import ordering for packages/domain & packages/mod-*
 * 2. Strict isolation: packages/* cannot import apps/* or @repo/strapi-types
 * 3. Headless domain modules cannot import next/* (Next.js internals belong in apps/ui)
 */

export const workspaceImportRules = {
  "import-x/order": [
    "error",
    {
      groups: ["builtin", "external", "internal"],
      pathGroupsExcludedImportTypes: ["builtin"],
      pathGroups: [
        {
          pattern: "@repo/**",
          group: "internal",
          position: "after",
        },
      ],
      "newlines-between": "always",
      alphabetize: { order: "asc", caseInsensitive: true },
    },
  ],
}

/** @type {import("eslint").Linter.Config[]} */
export const packageIsolationConfigs = [
  {
    files: ["packages/**/*.{js,ts,jsx,tsx,cjs,mjs}"],
    ignores: ["packages/design-system/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["apps/*", "**/apps/**"],
              message: "Packages must never import application code from apps/*.",
            },
            {
              group: ["@repo/strapi-types", "**/strapi-types/**"],
              message:
                "Domain packages must never import @repo/strapi-types. Keep packages independent of Strapi schemas.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["packages/mod-*/**/*.{js,ts,jsx,tsx,cjs,mjs}", "packages/core/**/*.{js,ts,jsx,tsx,cjs,mjs}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["apps/*", "**/apps/**"],
              message: "Packages must never import application code from apps/*.",
            },
            {
              group: ["@repo/strapi-types", "**/strapi-types/**"],
              message:
                "Domain packages must never import @repo/strapi-types. Keep packages independent of Strapi schemas.",
            },
            {
              group: ["next", "next/*"],
              message:
                "Headless domain modules must not import Next.js. Next.js integration belongs in apps/ui.",
            },
          ],
        },
      ],
    },
  },
]

