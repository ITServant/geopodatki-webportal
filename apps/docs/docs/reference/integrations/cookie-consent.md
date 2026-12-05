---
sidebar_position: 5
---

# Cookie Consent

The template includes a GDPR-compliant cookie consent banner with per-category opt-in controls.

## How it works

1. **First visit** — A glassmorphism banner appears at the bottom of the screen with three options:
   - **Accept All** — enables analytics + marketing cookies
   - **Reject All** — only essential cookies (session, CSRF, locale)
   - **Customize** — per-category toggles

2. **Decision stored** — Preferences are saved in a `cookie-consent` JSON cookie (1-year expiry)

3. **Components react** — The decision fires a `cookie-consent-changed` custom event. Components like `TrackingScripts` and Sentry initialization listen for this event and enable/disable accordingly.

## Consent categories

| Category      | Required        | What it gates                                                    |
| ------------- | --------------- | ---------------------------------------------------------------- |
| **Essential** | Yes (always on) | Session cookies, CSRF tokens, locale preferences                 |
| **Analytics** | Opt-in          | Sentry error tracking, analytics scripts, performance monitoring |
| **Marketing** | Opt-in          | Ad pixels, retargeting (placeholder for future integration)      |

## Adding a new gated feature

Any component can listen for consent changes:

```tsx
"use client"

import { useEffect, useState } from "react"
import { getConsent } from "@/lib/cookie-consent"

function MyAnalyticsFeature() {
  const [enabled, setEnabled] = useState(false)

  useEffect(() => {
    const check = () => {
      const consent = getConsent()
      setEnabled(consent?.analytics ?? false)
    }

    check()
    window.addEventListener("cookie-consent-changed", check)
    return () => window.removeEventListener("cookie-consent-changed", check)
  }, [])

  if (!enabled) return null

  return <div>Analytics initialized</div>
}
```

## Resetting consent

Users can reset their consent programmatically:

```ts
import { resetConsent } from "@/lib/cookie-consent"
resetConsent() // removes the cookie, banner shows again on next visit
```

## Files

| File                                                   | Purpose                                          |
| ------------------------------------------------------ | ------------------------------------------------ |
| `apps/ui/src/lib/cookie-consent.ts`                    | Types, cookie read/write helpers, event dispatch |
| `apps/ui/src/components/elementary/CookieConsent.tsx`  | Glassmorphism banner UI component                |
| `apps/ui/src/components/providers/TrackingScripts.tsx` | Gated tracking script wrapper                    |
| `apps/ui/src/app/[locale]/layout.tsx`                  | Banner rendered in root layout                   |

## Styling

The banner uses the template's glassmorphism design system with Tailwind utility classes. To customize:

- Background: `bg-white/[0.06]` — adjust opacity for more/less transparency
- Border: `border-white/15` — adjust opacity for border visibility
- Backdrop blur: `backdrop-blur-xl` — use `backdrop-blur-2xl` or `backdrop-blur-md`
- Accent color: `bg-violet-600` — replace with your primary brand color
