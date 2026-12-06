/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-namespace */
/**
 * Local type compatibility shim replacing `@repo/strapi-types` (Stage B Strapi decoupling, ADR-0001 / B10).
 */
export type ID = string

export interface CompatRecord {
  id: any
  documentId?: string
  __component: string
  content?: any
  seo?: CompatRecord
  localizations?: CompatRecord[]
  items?: CompatRecord[]
  links?: CompatRecord[]
  list?: CompatRecord[]
  accordions?: CompatRecord[]
  features?: CompatRecord[]
  figures?: CompatRecord[]
  cards?: CompatRecord[]
  badges?: CompatRecord[]
  panels?: CompatRecord[]
  glassPanels?: CompatRecord[]
  sections?: CompatRecord[]
  categoryItems?: CompatRecord[]
  primaryButtons?: CompatRecord[]
  navbarItems?: CompatRecord[]
  images?: CompatRecord[]
  [key: string]: any
}

export namespace UID {
  export type ContentType =
    | "api::page.page"
    | "api::redirect.redirect"
    | "api::navbar.navbar"
    | "api::footer.footer"
    | (string & {})
  export type Component = string
  export type Service = string
}

export namespace Data {
  export type ContentType<_T extends string = string> = CompatRecord
  export type Component<_T extends string = string> = CompatRecord
  export type Entity<_T extends string = string> = CompatRecord
}

export type FindMany<_T extends UID.ContentType = string> = Record<string, any>
export type FindFirst<_T extends UID.ContentType = string> = Record<string, any>
export type Result<
  _TUID extends UID.ContentType = string,
  _TParams = never,
> = CompatRecord
