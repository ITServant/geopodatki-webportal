# 05 — CMS Schemas & Content Plane Governance

> **Superseded for `geopodatki.si` (`ADR-0001`, `ADR-0004`):** Strapi v5 is dropped for `geopodatki.si` (Stage A docs applied; Stage B removes `apps/strapi` after `B10`). Editorial, legal, and guide content lives in `apps/ui/content/**/*.mdx` with Zod frontmatter schemas and build-time Orama `public/search-index.json`; operational entities (`ops.company`, `ops.offer`, `pricing.*`, `cadastre_meta.opn_rule`) live in Drizzle schemas under `packages/mod-ops` and `packages/mod-cadastre`.

## 1. Upstream Kernel Meta-Types

The Upstream Kernel Strapi instance maintains strictly industry-agnostic metadata schemas:

1. **`page` (Collection Type)**: Dynamic zones for composable page components, SEO metadata, slug hierarchy, and publication state.
2. **`navbar` (Single Type)**: Navigation items, nested menus, CTA buttons, and language switcher configuration.
3. **`footer` (Single Type)**: Column groupings, social links, legal notices, and copyright text.
4. **`legal-document` (Collection Type)**: Versioned legal documents (Privacy Policy, Terms of Service, Cookie Policy) with effective dates and locale translations.
5. **`redirect` (Collection Type)**: Source path, destination URL, status code (`301` vs `302`), and permanent redirect rules.
6. **`hierarchy` (Single / Virtual)**: Tree structure mapping page slugs to parent-child breadcrumbs and URL paths.

> **Rule**: Sector-specific content types (e.g., `dish`, `lunch-menu`, `real-estate-property`, `advisor-profile`) must remain in downstream tenant repositories and are never added to the upstream template.

## 2. API Token Least-Privilege Boundary

Strapi API tokens are divided into strict operational privilege tiers:

- **Read-Only Public Token (`STRAPI_READ_ONLY_TOKEN`)**:
  - Grants read access exclusively to published `page`, `navbar`, `footer`, `legal-document`, and `redirect` records.
  - Used by Next.js SSR build and revalidation fetchers.
- **Privileged Content Manager Token (`STRAPI_ADMIN_TOKEN`)**:
  - Restricted to migration scripts, preview draft resolvers, and automated MCP seeding jobs.
  - Never exposed to browser clients or general Server Actions.
- **Enforcement**: Gate S10 meta-schema hash verification in CI.
