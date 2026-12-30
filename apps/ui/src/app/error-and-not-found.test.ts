import React, { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
}))

// Vitest config omits the automatic JSX transform plugin; expose React globally for SSR markup tests.
// eslint-disable-next-line unicorn/no-global-object-property-assignment
;(globalThis as typeof globalThis & { React: typeof React }).React = React

vi.mock("@/lib/env-vars", () => ({
  getEnvVar: (name: string) => process.env[name],
}))

vi.mock("@/components/elementary/MarcomHeader", () => ({
  MarcomHeader: () => createElement("header", null, "HEADER"),
}))

vi.mock("@/components/elementary/MarcomFooter", () => ({
  MarcomFooter: () => createElement("footer", null, "FOOTER"),
}))

import ErrorPage from "@/app/[locale]/error"
import LocaleNotFound, {
  metadata as localeNotFoundMetadata,
} from "@/app/[locale]/not-found"
import OfflinePage, {
  metadata as offlineMetadata,
} from "@/app/[locale]/offline/page"
import GlobalError from "@/app/global-error"
import RootNotFound, { metadata as rootNotFoundMetadata } from "@/app/not-found"

describe("branded 404, error, and offline screens", () => {
  it("sets noindex, follow on both root and locale 404 metadata", () => {
    expect(rootNotFoundMetadata.robots).toEqual({ index: false, follow: true })
    expect(localeNotFoundMetadata.robots).toEqual({
      index: false,
      follow: true,
    })
    expect(offlineMetadata.robots).toEqual({ index: false, follow: false })
  })

  it("renders root branded Slovenian 404 with all recovery actions", () => {
    const html = renderToStaticMarkup(createElement(RootNotFound))

    expect(html).toContain("404")
    expect(html).toContain("Stran ali parcela ni bila najdena")
    expect(html).toContain('href="/sl/zemljevid"')
    expect(html).toContain("Odpri zemljevid")
    expect(html).toContain('href="/sl/iskalnik"')
    expect(html).toContain("Iskalnik parcel")
    expect(html).toContain('href="/sl"')
    expect(html).toContain("Nazaj na domačo stran")
    expect(html).toContain("podpora@geopodatki.si")
  })

  it("renders locale branded Slovenian 404 with all recovery actions", () => {
    const html = renderToStaticMarkup(createElement(LocaleNotFound))

    expect(html).toContain("404")
    expect(html).toContain("Stran ali parcela ni bila najdena")
    expect(html).toContain('href="/sl/zemljevid"')
    expect(html).toContain('href="/sl/iskalnik"')
    expect(html).toContain('href="/sl"')
    expect(html).toContain("podpora@geopodatki.si")
  })

  it("renders branded Slovenian error boundary with digest and recovery links", () => {
    const error = Object.assign(new Error("Boom"), { digest: "GP-DIGEST-123" })
    const html = renderToStaticMarkup(
      createElement(ErrorPage, { error, reset: vi.fn() })
    )

    expect(html).toContain("Pri nalaganju strani je prišlo do napake")
    expect(html).toContain("Poskusi znova")
    expect(html).toContain('href="/sl"')
    expect(html).toContain("GP-DIGEST-123")
    expect(html).toContain("podpora@geopodatki.si")
    expect(html).not.toContain("This page couldn")
  })

  it("renders branded Slovenian global error boundary with digest", () => {
    const error = Object.assign(new Error("Root boom"), {
      digest: "GP-ROOT-999",
    })
    const html = renderToStaticMarkup(
      createElement(GlobalError, { error, reset: vi.fn() })
    )

    expect(html).toContain("Pri nalaganju strani je prišlo do napake")
    expect(html).toContain("Poskusi znova")
    expect(html).toContain('href="/sl"')
    expect(html).toContain("GP-ROOT-999")
    expect(html).toContain("podpora@geopodatki.si")
    expect(html).toContain("ECO-VIVO d.o.o.")
    expect(html).not.toContain("This page couldn")
  })

  it("renders branded Slovenian offline page", () => {
    const html = renderToStaticMarkup(createElement(OfflinePage))

    expect(html).toContain("Ni internetne povezave")
    expect(html).toContain("Poskusi znova")
    expect(html).toContain("podpora@geopodatki.si")
    expect(html).not.toContain("You’re offline")
    expect(html).not.toContain("Try again")
  })
})
