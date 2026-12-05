---
"@itservant/mod-crm": minor
---

Generalize `CreateAccountSchema.brandId` to accept any non-empty brand identifier (`z.string().min(1)`) and add package release metadata (`files`, `repository`, `publishConfig`) for GitHub Packages distribution.
