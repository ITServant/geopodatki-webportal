# 08 — SEO, AI Agents & Accessibility Standards

## 1. Machine-Readable Knowledge & AI Agents (`llms.txt`)

The platform kernel generates structured endpoints for AI scrapers and search agents:

- `/llms.txt`: Summary of site hierarchy, primary commercial offerings, and API capabilities.
- `/llms-full.txt`: Comprehensive markdown representation of published content for LLM ingestion.
- Standardized metadata tags (`robots.txt`, dynamic `sitemap.xml`) generated automatically across all active locales.

## 2. Structured Data (JSON-LD) Generator Ports

Domain packages provide pure JSON-LD schema generation:

- **Organization / LocalBusiness**: NAP (Name, Address, Phone), geo-coordinates, opening hours, price range.
- **Product / Offer**: Standardized schema with currency, price, availability status, and EU VAT breakdown.
- **FAQPage & BreadcrumbList**: Auto-derived from page hierarchy and content blocks.

## 3. The `410 Gone` Disabled-Module Rule (Gate P10)

When an optional module is disabled in `ConfigEnvelope`:

- Routes belonging to that module immediately respond with HTTP `410 Gone`.
- Search engines are instructed to de-index disabled paths.
- Disabled module routes are automatically pruned from `sitemap.xml`.

## 4. Multi-Locale `hreflang` & Canonical URL Invariants

- Every page must declare a canonical link pointing to its primary URL.
- Alternate language links (`rel="alternate" hreflang="xx"`) must exist for every active locale plus an explicit `x-default` entry.
- Broken or asymmetrical `hreflang` references fail Gate S6 in CI.
