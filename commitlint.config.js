module.exports = {
  extends: [
    "@commitlint/config-conventional",
    "@commitlint/config-pnpm-scopes",
  ],
  rules: {
    "scope-enum": async (ctx) => {
      const { default: pnpmScopesConfig } =
        await import("@commitlint/config-pnpm-scopes")
      const [level, applicable, scopes] =
        await pnpmScopesConfig.rules["scope-enum"](ctx)
      const extraScopes = ["fixtures", "mod-cadastre", "mod-accounting-minimax"]

      return [
        level,
        applicable,
        Array.from(new Set([...scopes, ...extraScopes])),
      ]
    },
  },
}
