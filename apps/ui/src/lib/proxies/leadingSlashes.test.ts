import { NextRequest } from "next/server"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

vi.mock("@/lib/env-vars", () => ({
  getEnvVar: (name: string) => process.env[name],
}))

vi.mock("@/lib/logging", () => ({
  logError: vi.fn(),
}))

vi.mock("next-intl/middleware", () => ({
  default: () => vi.fn(),
}))

vi.mock("next-intl/navigation", () => ({
  createNavigation: () => ({
    Link: vi.fn(),
    redirect: vi.fn(),
    usePathname: vi.fn(),
    useRouter: vi.fn(),
  }),
}))

import { httpsRedirect } from "@/lib/proxies/httpsRedirect"
import { collapseLeadingSlashes, normalizeLeadingSlashes } from "@/proxy"

describe("double-slash normalization", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it("collapses repeated leading slashes and backslashes safely", () => {
    expect(collapseLeadingSlashes("//b")).toBe("/b")
    expect(collapseLeadingSlashes("///b/c")).toBe("/b/c")
    expect(collapseLeadingSlashes("//evil.com")).toBe("/evil.com")
    expect(collapseLeadingSlashes(String.raw`/\b`)).toBe("/b")
    expect(collapseLeadingSlashes("///")).toBe("/")
    expect(collapseLeadingSlashes("/zemljevid")).toBe("/zemljevid")
  })

  it("rewrites //b? to same-origin /sl/b without redirecting externally", () => {
    const req = new NextRequest("https://geopodatki.si//b?")
    const res = normalizeLeadingSlashes(req)

    expect(res).not.toBeNull()
    expect(res?.headers.get("location")).toBeNull()
    const rewriteUrl = res?.headers.get("x-middleware-rewrite")
    expect(rewriteUrl).toBe("https://geopodatki.si/sl/b")
  })

  it("prevents protocol-relative open redirect for //evil.com", () => {
    const req = new NextRequest("https://geopodatki.si//evil.com?x=1")
    const res = normalizeLeadingSlashes(req)

    expect(res).not.toBeNull()
    expect(res?.headers.get("location")).toBeNull()
    const rewriteUrl = res?.headers.get("x-middleware-rewrite")
    expect(rewriteUrl).toBe("https://geopodatki.si/sl/evil.com?x=1")
  })

  it("keeps /sl prefix intact for //sl/zemljevid", () => {
    const req = new NextRequest("https://geopodatki.si//sl/zemljevid")
    const res = normalizeLeadingSlashes(req)

    expect(res).not.toBeNull()
    expect(res?.headers.get("x-middleware-rewrite")).toBe(
      "https://geopodatki.si/sl/zemljevid"
    )
  })

  it("returns null for normal single-slash paths", () => {
    expect(
      normalizeLeadingSlashes(new NextRequest("https://geopodatki.si/"))
    ).toBeNull()
    expect(
      normalizeLeadingSlashes(
        new NextRequest("https://geopodatki.si/zemljevid")
      )
    ).toBeNull()
    expect(
      normalizeLeadingSlashes(
        new NextRequest("https://geopodatki.si/sl/iskalnik?obcina=1")
      )
    ).toBeNull()
  })

  it("ensures httpsRedirect never produces a protocol-relative double-slash Location", () => {
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("DISABLE_HTTPS_REDIRECT", "false")

    // eslint-disable-next-line unicorn/prefer-https
    const req = new NextRequest("http://geopodatki.si//b?", {
      headers: { host: "geopodatki.si", "x-forwarded-proto": "http" },
    })
    const res = httpsRedirect(req)

    expect(res?.status).toBe(301)
    expect(res?.headers.get("location")).toBe("https://geopodatki.si/b")
  })
})
