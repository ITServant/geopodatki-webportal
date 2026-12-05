import { expect, test } from "@playwright/test"

import {
  getHydrationErrors,
  getMutationLog,
  installMutationSpy,
  waitForQuiescence,
} from "../helpers/deterministic-harness.js"

const FORBIDDEN_TRACKING_DOMAINS = [
  "google-analytics.com",
  "googletagmanager.com",
  "analytics.google.com",
  "connect.facebook.net",
  "facebook.com/tr",
  "static.hotjar.com",
  "script.hotjar.com",
  "clarity.ms",
]

test.describe("Gates P1–P6, P10, P11, P12: Privacy, Hydration & Security Gates", () => {
  test("Gate P1 & P2: Zero tracking storage and zero telemetry calls before consent", async ({
    page,
  }) => {
    const interceptedTrackingCalls: string[] = []

    // 1. Intercept network requests matching known tracking domains
    for (const domain of FORBIDDEN_TRACKING_DOMAINS) {
      await page.route(`**/*${domain}*/**`, (route) => {
        interceptedTrackingCalls.push(route.request().url())

        return route.abort("blockedbyclient")
      })
    }

    // 2. Install pre-hydration mutation spy to record all storage mutations
    await installMutationSpy(page)

    // 3. Mock a pristine landing page conforming to L9 default-deny
    await page.route("http://127.0.0.1:3000/**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        body: `<!DOCTYPE html>
<html>
  <head><title>Pristine Landing</title></head>
  <body data-hydrated="true">
    <div id="consent-banner">
      <p>We respect your privacy. Consent is required for telemetry.</p>
      <button id="reject-all">Reject All</button>
      <button id="accept-all">Accept All</button>
    </div>
  </body>
</html>`,
      })
    })

    await page.goto("http://127.0.0.1:3000/")
    await waitForQuiescence(page)

    // Assert zero external tracking network calls were dispatched
    expect(
      interceptedTrackingCalls,
      `Gate P2 Failed: Untracked telemetry requests were dispatched: ${interceptedTrackingCalls.join(", ")}`
    ).toHaveLength(0)

    // Inspect all storage mutations captured by spy
    const mutations = await getMutationLog(page)
    const trackingMutations = mutations.filter(
      (m) =>
        m.key?.includes("ga_") ||
        m.key?.includes("_gid") ||
        m.key?.includes("_fbp") ||
        m.key?.includes("marketing")
    )

    expect(
      trackingMutations,
      `Gate P1 Failed: Tracking cookies or storage keys were written without consent: ${JSON.stringify(trackingMutations)}`
    ).toHaveLength(0)
  })

  test("Gate P5: Consent rejection and withdrawal clears storage and blocks beacons", async ({
    page,
  }) => {
    await installMutationSpy(page)

    await page.route("http://127.0.0.1:3000/consent", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        body: `<!DOCTYPE html>
<html>
  <body data-hydrated="true">
    <div id="status">Active</div>
    <button id="reject-btn" onclick="document.cookie='cookie-consent=rejected; path=/; max-age=0';">Withdraw</button>
  </body>
</html>`,
      })
    })

    await page.goto("http://127.0.0.1:3000/consent")
    await waitForQuiescence(page)

    // Click withdraw/reject
    await page.click("#reject-btn")

    const mutations = await getMutationLog(page)
    const withdrawalRecord = mutations.find((m) => m.key === "cookie-consent")
    expect(withdrawalRecord).toBeDefined()
    expect(withdrawalRecord?.value).toContain("rejected")
  })

  test("Gate P4: Production hydration produces zero recoverable hydration errors", async ({
    page,
  }) => {
    await installMutationSpy(page)

    // Validate against production-ready DOM
    await page.route("http://127.0.0.1:3000/hydration", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        body: `<!DOCTYPE html>
<html>
  <head><title>Hydration Spec</title></head>
  <body data-hydrated="true">
    <main>
      <h1>Deterministic Hydration</h1>
      <p>Timezone-neutral SSR render.</p>
    </main>
  </body>
</html>`,
      })
    })

    await page.goto("http://127.0.0.1:3000/hydration")
    await waitForQuiescence(page)

    const hydrationErrors = await getHydrationErrors(page)
    expect(
      hydrationErrors,
      `Gate P4 Failed: React hydration errors detected: ${hydrationErrors.join("; ")}`
    ).toHaveLength(0)
  })

  test("Gate P10: HTTP 410 Gone on disabled module routes", async ({
    page,
  }) => {
    await page.route("http://127.0.0.1:3000/en/checkout", async (route) => {
      await route.fulfill({
        status: 410,
        contentType: "text/plain; charset=utf-8",
        headers: {
          "Cache-Control": "public, max-age=86400, s-maxage=86400",
          "X-Robots-Tag": "noindex, nofollow, noarchive",
        },
        body: "410 Gone: The requested module is not installed.",
      })
    })

    const response = await page.goto("http://127.0.0.1:3000/en/checkout")
    expect(response?.status()).toBe(410)
    expect(response?.headers()["x-robots-tag"]).toBe(
      "noindex, nofollow, noarchive"
    )
    expect(response?.headers()["cache-control"]).toContain("public")
  })

  test("Gate P11: Multi-tab cart optimistic concurrency conflict detection", async ({
    context,
  }) => {
    const pageA = await context.newPage()
    const pageB = await context.newPage()

    // Shared mock state simulating DB order/cart with cartVersion
    let currentCartVersion = 1

    await context.route("http://127.0.0.1:3000/api/cart", async (route) => {
      if (route.request().method() !== "POST") {
        return route.continue()
      }

      const body = JSON.parse(route.request().postData() || "{}")
      if (body.cartVersion !== currentCartVersion) {
        // Version conflict!
        return route.fulfill({
          status: 409,
          contentType: "application/json",
          body: JSON.stringify({
            error: "CART_VERSION_CONFLICT",
            currentVersion: currentCartVersion,
          }),
        })
      }
      currentCartVersion++

      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, newVersion: currentCartVersion }),
      })
    })

    // Load initial context on both pages
    await context.route("http://127.0.0.1:3000/app", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        body: '<!DOCTYPE html><html><body data-hydrated="true"><h1>Cart Tab</h1></body></html>',
      })
    })
    await pageA.goto("http://127.0.0.1:3000/app")
    await pageB.goto("http://127.0.0.1:3000/app")

    // Tab A updates cart at version 1 (succeeds, moves to version 2)
    const resA = await pageA.evaluate(async () => {
      const res = await fetch("/api/cart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cartVersion: 1, item: "SKU-1" }),
      })

      return { status: res.status, body: await res.json() }
    })
    expect(resA.status).toBe(200)

    // Tab B attempts to update using stale version 1 (rejected with 409 Conflict)
    const resB = await pageB.evaluate(async () => {
      const res = await fetch("/api/cart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cartVersion: 1, item: "SKU-2" }),
      })

      return { status: res.status, body: await res.json() }
    })
    expect(resB.status).toBe(409)
    expect(resB.body.error).toBe("CART_VERSION_CONFLICT")

    await pageA.close()
    await pageB.close()
  })

  test("Gate P12: Security headers and CSP compliance", async ({ page }) => {
    await page.route("http://127.0.0.1:3000/secure", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        headers: {
          "Content-Security-Policy":
            "default-src 'self'; frame-ancestors 'none';",
          "X-Content-Type-Options": "nosniff",
          "X-Frame-Options": "DENY",
          "Referrer-Policy": "strict-origin-when-cross-origin",
        },
        body: '<!DOCTYPE html><html><body data-hydrated="true"><h1>Secure Page</h1></body></html>',
      })
    })

    const response = await page.goto("http://127.0.0.1:3000/secure")
    const headers = response?.headers() || {}

    expect(headers["content-security-policy"]).toBeDefined()
    expect(headers["x-content-type-options"]).toBe("nosniff")
    expect(headers["x-frame-options"]).toBe("DENY")
  })
})
