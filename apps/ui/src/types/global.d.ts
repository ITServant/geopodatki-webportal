// Use type safe message keys with `next-intl`
import type { routing } from "@/lib/navigation"

import type messages from "../../locales/en.json"

// https://next-intl.dev/docs/workflows/typescript
declare module "next-intl" {
  interface AppConfig {
    Locale: (typeof routing.locales)[number]
    Messages: typeof messages
    // In case you want to use useFormatter
    // Formats: typeof formats
  }
}

// Required globally by the Next.js App Router in this codebase.
// Next.js injects these types at build time via .next/types, but the
// app router's async params shape needs ambient declarations for
// editor/ESLint/typecheck use.
type PageProps<_Route extends string = string> = {
  params:
    | Promise<Record<string, string | string[]>>
    | Record<string, string | string[]>
  searchParams?:
    | Promise<Record<string, string | string[] | undefined>>
    | Record<string, string | string[] | undefined>
}

type LayoutProps<_Route extends string = string> = {
  children: React.ReactNode
  params:
    | Promise<Record<string, string | string[]>>
    | Record<string, string | string[]>
}
