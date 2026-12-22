import { NextRequest, NextResponse } from "next/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/navigation", () => ({
  routing: {
    locales: ["sl"],
    defaultLocale: "sl",
  },
}))

import { dynamicRewrite } from "./dynamicRewrite"

const intlStub = () => NextResponse.next()

describe("dynamicRewrite", () => {
  it("does not rewrite /sl/prijava/potrditev with query params", () => {
    const req = new NextRequest(
      "https://geopodatki.si/sl/prijava/potrditev?token=test&callbackURL=%2Fsl%2Fracun"
    )
    expect(dynamicRewrite(req, intlStub)).toBeNull()
  })

  it("uses an absolute path when rewriting dynamic routes with search params", () => {
    const req = new NextRequest("https://geopodatki.si/sl/kontakt?tema=b2b")
    const res = dynamicRewrite(req, intlStub)
    expect(res).not.toBeNull()
    expect(res?.headers.get("x-middleware-rewrite")).toBe(
      "https://geopodatki.si/sl/dynamic/kontakt?tema=b2b"
    )
  })
})
