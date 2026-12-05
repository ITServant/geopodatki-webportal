import { themes as prismThemes } from "prism-react-renderer"
import type { Config } from "@docusaurus/types"
import type * as Preset from "@docusaurus/preset-classic"

const url = process.env.DOCUSAURUS_URL ?? "https://your-org.github.io"
const baseUrl = process.env.DOCUSAURUS_BASE_URL ?? "/nextjs-stack-template/"

const config: Config = {
  markdown: {
    mermaid: true,
    hooks: {
      onBrokenMarkdownLinks: "warn",
    },
  },
  themes: ["@docusaurus/theme-mermaid"],
  plugins: [
    [
      require.resolve("@easyops-cn/docusaurus-search-local"),
      {
        hashed: true,
        indexDocs: true,
        indexBlog: false,
        docsRouteBasePath: "/",
      },
    ],
  ],
  organizationName: "your-org",
  projectName: "nextjs-stack-template",
  title: "Strapi Next Monorepo Starter",
  tagline: "Enterprise-grade Strapi v5 + Next.js starter template",
  url,
  baseUrl,
  onBrokenLinks: "warn",
  favicon: "img/favicon.svg",

  i18n: {
    defaultLocale: "en",
    locales: ["en"],
  },

  presets: [
    [
      "classic",
      {
        docs: {
          sidebarPath: "./sidebars.ts",
          editUrl:
            "https://github.com/your-org/nextjs-stack-template/edit/main/apps/docs/",
        },
        blog: false,
        theme: {
          customCss: "./src/css/custom.css",
        },
      } satisfies Preset.Options,
    ],
  ],

  themeConfig: {
    navbar: {
      title: "Strapi Next Starter",
      items: [
        {
          type: "docSidebar",
          sidebarId: "docs",
          position: "left",
          label: "Docs",
        },
        {
          href: "https://app.example.com",
          label: "Live demo",
          position: "right",
        },
        {
          href: "https://github.com/your-org/nextjs-stack-template",
          label: "GitHub",
          position: "right",
        },
      ],
    },
    footer: {
      style: "dark",
      copyright: `Copyright © ${new Date().getFullYear()} Your Company. Report docs issues on <a href="https://github.com/your-org/nextjs-stack-template/issues">GitHub</a>.`,
    },
    prism: {
      theme: prismThemes.oneLight,
      darkTheme: prismThemes.oneDark,
      additionalLanguages: ["bash", "json", "typescript"],
    },
  } satisfies Preset.ThemeConfig,
}

export default config
