import { ROOT_PAGE_PATH } from "@repo/shared-data"
import { notFound } from "next/navigation"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"
import { use } from "react"

import { Breadcrumbs } from "@/components/elementary/Breadcrumbs"
import { Container } from "@/components/elementary/Container"
import { ErrorBoundary } from "@/components/elementary/ErrorBoundary"
import { PageContentComponents } from "@/components/page-builder"
import StrapiStructuredData from "@/components/page-builder/components/seo-utilities/StrapiStructuredData"
import { logger } from "@/lib/logging"
import { redirect } from "@/lib/navigation"
import { fetchPageWithFallback } from "@/lib/strapi-api/content/server"
import { cn } from "@/lib/styles"

interface Props {
  params: {
    locale: string
    rest?: string[]
  }
  searchParams?: Record<string, string | string[] | undefined>
}

export default function StrapiPageView({ params, searchParams }: Props) {
  const locale = params.locale as Locale

  setRequestLocale(locale)

  const fullPath = ROOT_PAGE_PATH + (params.rest ?? []).join("/")
  const { response, resolvedLocale } = use(
    fetchPageWithFallback(fullPath, locale)
  )

  const data = response?.data
  if (data?.content == null) {
    notFound()
  }

  // When the page was found in a fallback locale, issue a 307 temporary
  // redirect to the same path in the resolved locale. This keeps SEO clean
  // (single canonical URL per language version) and avoids mismatched
  // <HTML lang> / URL pairs.
  if (resolvedLocale !== null && resolvedLocale !== locale) {
    redirect({
      href: fullPath === ROOT_PAGE_PATH ? ROOT_PAGE_PATH : fullPath,
      locale: resolvedLocale,
    })
  }

  const { content, ...restPageData } = data

  return (
    <>
      <StrapiStructuredData structuredData={data?.seo?.structuredData} />

      <main className={cn("flex w-full flex-col overflow-hidden")}>
        <Container className="mb-10 md:mb-20">
          <Breadcrumbs
            breadcrumbs={response?.meta?.breadcrumbs}
            className="mt-6 mb-6"
            locale={locale}
          />
        </Container>

        {content
          .filter(
            (comp: null | { __component: string; id: string | number }) =>
              comp != null
          )
          .map((comp: { __component: string; id: string | number }) => {
            const name = comp.__component
            const id = comp.id
            const key = `${name}-${id}`
            const Component = PageContentComponents[name]
            if (Component == null) {
              logger.warn("Unknown page-builder component", { name, id })

              return (
                <div key={key} className="font-medium text-red-500">
                  Component &quot;{key}&quot; is not implemented on the
                  frontend.
                </div>
              )
            }

            return (
              <ErrorBoundary key={key}>
                <div className={cn("mb-20 md:mb-32 lg:mb-40")}>
                  <Component
                    component={comp}
                    pageParams={params}
                    page={restPageData}
                    searchParams={searchParams}
                  />
                </div>
              </ErrorBoundary>
            )
          })}
      </main>
    </>
  )
}
