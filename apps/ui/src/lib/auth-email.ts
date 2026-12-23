import { renderEmailTemplate } from "@itservant/mod-ops"

/**
 * Branded Magic Link email template for geopodatki.si / ECO-VIVO d.o.o.
 * Delegates to the shared `@itservant/mod-ops` transactional email shell.
 */
export function buildBrandedMagicLinkEmail(safeUrl: string): {
  subject: string
  html: string
  text: string
} {
  return renderEmailTemplate({
    template: "auth_user_magic_link",
    magicLinkUrl: safeUrl,
  })
}
