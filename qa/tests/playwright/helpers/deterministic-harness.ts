import type { Page } from "@playwright/test"

/**
 * Deterministic Test Harness for Quality Gates (P0-016 / F28-F30 / F32-F34)
 *
 * Provides:
 * 1. `installMutationSpy`: Records all cookie, storage, indexedDB, cache, and beacon operations
 *    installed before page scripts via `addInitScript` (eliminating CDP race).
 * 2. `waitForQuiescence`: Awaits `data-hydrated="true"` and a mutation/request-quiet window.
 * 3. `probeHydrationErrors`: Checks `window.__hydrationErrors` populated by `onRecoverableError`.
 */

export interface MutationRecord {
  target:
    | "cookie"
    | "localStorage"
    | "sessionStorage"
    | "indexedDB"
    | "caches"
    | "sendBeacon"
  key?: string
  value?: string
  timestamp: number
  stack?: string
}

declare global {
  interface Window {
    __mutationSpyLog?: MutationRecord[]
    __hydrationErrors?: string[]
  }
}

export const MUTATION_SPY_INIT_SCRIPT = `
(function() {
  window.__mutationSpyLog = window.__mutationSpyLog || [];
  window.__hydrationErrors = window.__hydrationErrors || [];

  function record(target, key, value) {
    var stack = (new Error()).stack;
    window.__mutationSpyLog.push({
      target: target,
      key: key,
      value: value ? String(value) : undefined,
      timestamp: Date.now(),
      stack: stack
    });
  }

  // 1. Intercept document.cookie
  var originalCookieDescriptor = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie') ||
                                Object.getOwnPropertyDescriptor(HTMLDocument.prototype, 'cookie');
  if (originalCookieDescriptor && originalCookieDescriptor.set) {
    Object.defineProperty(document, 'cookie', {
      configurable: true,
      enumerable: true,
      get: function() { return originalCookieDescriptor.get.call(this); },
      set: function(val) {
        var key = val.split('=')[0].trim();
        record('cookie', key, val);
        return originalCookieDescriptor.set.call(this, val);
      }
    });
  }

  // 2. Intercept localStorage
  var origLocalSet = Storage.prototype.setItem;
  Storage.prototype.setItem = function(k, v) {
    record(this === window.localStorage ? 'localStorage' : 'sessionStorage', k, v);
    return origLocalSet.apply(this, arguments);
  };

  // 3. Intercept indexedDB.open
  if (window.indexedDB) {
    var origIdbOpen = window.indexedDB.open;
    window.indexedDB.open = function(name) {
      record('indexedDB', name);
      return origIdbOpen.apply(this, arguments);
    };
  }

  // 4. Intercept caches.open
  if (window.caches) {
    var origCachesOpen = window.caches.open;
    window.caches.open = function(name) {
      record('caches', name);
      return origCachesOpen.apply(this, arguments);
    };
  }

  // 5. Intercept navigator.sendBeacon
  if (navigator.sendBeacon) {
    var origBeacon = navigator.sendBeacon;
    navigator.sendBeacon = function(url) {
      record('sendBeacon', url);
      return origBeacon.apply(this, arguments);
    };
  }
})();
`

export async function installMutationSpy(page: Page): Promise<void> {
  await page.addInitScript({ content: MUTATION_SPY_INIT_SCRIPT })
}

export async function getMutationLog(page: Page): Promise<MutationRecord[]> {
  return page.evaluate(() => window.__mutationSpyLog || [])
}

export async function getHydrationErrors(page: Page): Promise<string[]> {
  return page.evaluate(() => window.__hydrationErrors || [])
}

export async function waitForQuiescence(
  page: Page,
  opts?: { timeoutMs?: number; quietWindowMs?: number }
): Promise<void> {
  const timeoutMs = opts?.timeoutMs ?? 10_000
  const quietWindowMs = opts?.quietWindowMs ?? 1500

  // 1. Await data-hydrated="true"
  await page.waitForSelector('[data-hydrated="true"]', { timeout: timeoutMs })

  // 2. Quiescence window: no mutations for quietWindowMs
  const startTime = Date.now()
  let lastMutationCount = await page.evaluate(
    () => window.__mutationSpyLog?.length ?? 0
  )
  let quietSince = Date.now()

  while (Date.now() - startTime < timeoutMs) {
    await page.waitForTimeout(200) // Small polling step inside harness only
    const currentCount = await page.evaluate(
      () => window.__mutationSpyLog?.length ?? 0
    )

    if (currentCount !== lastMutationCount) {
      lastMutationCount = currentCount
      quietSince = Date.now()
    } else if (Date.now() - quietSince >= quietWindowMs) {
      return // Quiescence achieved!
    }
  }

  throw new Error(
    `waitForQuiescence timed out after ${timeoutMs}ms waiting for ${quietWindowMs}ms quiet window`
  )
}
