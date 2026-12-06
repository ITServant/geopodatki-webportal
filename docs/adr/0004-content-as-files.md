# ADR-0004: MDX-as-Code Content & Build-Time Orama Search

## Status

Accepted.

## Context

Marketing, legal (`/pravno`), and guide (`/vodnik/*`) pages change infrequently, require strict Slovenian copy/naming review (`elaborat`/`izvod` guard, zero `&`), and benefit from Git-reviewed diffs rather than a separate CMS runtime. Static-HTML search tools like Pagefind are unreliable against Next.js ISR/SSR routes.

## Decision

Store editorial, legal, and guide content in `apps/ui/content/**/*.mdx` with Zod-validated frontmatter. Compile `apps/ui/content/**/*.mdx` during prebuild into `apps/ui/public/search-index.json`, queried client-side via Orama (`~15 KB gz`). Defer Pagefind unless the site moves to full static export. Merge filesystem MDX routes with dynamic database generators in `sitemap.ts`.

## Consequences

- Zero CMS runtime dependency or database round-trips for editorial/legal pages.
- Content changes go through PR review and automated naming/CI checks (`content integrity` gate).
- Non-developer content edits require Git PRs (acceptable for technical/regulatory guides).

## Reversal cost

Low: MDX files and Zod frontmatter schemas can be exported/imported into a headless CMS without altering `apps/ui` route structure.
