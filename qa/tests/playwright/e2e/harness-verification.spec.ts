/* eslint-disable unicorn/no-document-cookie, unicorn/no-global-object-property-assignment */
import { expect, test } from "@playwright/test"

import {
  getHydrationErrors,
  getMutationLog,
  installMutationSpy,
} from "../helpers/deterministic-harness.js"

test.describe("P0-016 Deterministic Test Harness Self-Tests (F28-F30, F32-F34)", () => {
  test.beforeEach(async ({ page }) => {
    await installMutationSpy(page)
    await page.route("https://harness.test/**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        body: '<!DOCTYPE html><html><body data-hydrated="true"><h1>Harness Test</h1></body></html>',
      })
    })
    await page.goto("https://harness.test/")
  })

  test("mutation spy catches injected document.cookie write", async ({
    page,
  }) => {
    await page.evaluate(() => {
      document.cookie = "injected_cookie=42; path=/"
    })

    const log = await getMutationLog(page)
    const cookieRecord = log.find(
      (r) => r.target === "cookie" && r.key === "injected_cookie"
    )

    expect(cookieRecord).toBeDefined()
    expect(cookieRecord?.value).toContain("injected_cookie=42")
    expect(cookieRecord?.stack).toBeDefined()
  })

  test("mutation spy catches injected localStorage and sessionStorage writes", async ({
    page,
  }) => {
    await page.evaluate(() => {
      localStorage.setItem("injected_local", "val1")
      sessionStorage.setItem("injected_session", "val2")
    })

    const log = await getMutationLog(page)
    const localHit = log.find(
      (r) => r.target === "localStorage" && r.key === "injected_local"
    )
    const sessionHit = log.find(
      (r) => r.target === "sessionStorage" && r.key === "injected_session"
    )

    expect(localHit).toBeDefined()
    expect(localHit?.value).toBe("val1")
    expect(sessionHit).toBeDefined()
    expect(sessionHit?.value).toBe("val2")
  })

  test("harness detects injected React hydration errors via probe", async ({
    page,
  }) => {
    await page.evaluate(() => {
      window.__hydrationErrors = window.__hydrationErrors || []
      window.__hydrationErrors.push(
        "Minified React error #418; visit https://react.dev/errors/418"
      )
    })

    const errors = await getHydrationErrors(page)
    expect(errors.length).toBe(1)
    expect(errors[0]).toContain("Minified React error #418")
  })

  test("mutation spy captures navigator.sendBeacon invocations", async ({
    page,
  }) => {
    await page.evaluate(() => {
      if (navigator.sendBeacon) {
        navigator.sendBeacon("https://telemetry.example.com/log", "payload")
      }
    })

    const log = await getMutationLog(page)
    const beaconHit = log.find((r) => r.target === "sendBeacon")
    expect(beaconHit).toBeDefined()
    expect(beaconHit?.key).toContain("telemetry.example.com")
  })
})
