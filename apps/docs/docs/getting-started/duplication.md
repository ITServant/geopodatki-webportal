---
sidebar_position: 2
---

# Duplication Guide

Clone this template and adapt it for a new project in under 10 minutes.

## Step 1: Clone

```bash
git clone https://github.com/your-org/nextjs-stack-template new-project
cd new-project
```

## Step 2: Change the remote

```bash
git remote set-url origin git@github.com:your-org/new-project.git
git remote -v  # verify
```

## Step 3: Install & verify

```bash
pnpm install
pnpm dev           # starts UI + Strapi + docs
```

Make sure all three services start without errors before continuing.

## Step 4: Replace branding

Search and replace these tokens across the entire codebase:

| Token                    | Replace with             | Files affected                                      |
| ------------------------ | ------------------------ | --------------------------------------------------- |
| `My App`                 | Your project name        | `manifest.json`, `layout.tsx`, `og/route.tsx`       |
| `my-app`                 | Your project slug        | CSS class names, package names                      |
| `nextjs-stack-template`  | Your repo name           | `package.json`, `README.md`, `docusaurus.config.ts` |
| `your-org`               | Your GitHub org/username | `docusaurus.config.ts`, install docs, `README.md`   |
| `Your Company`           | Your company name        | `docusaurus.config.ts` footer                       |
| `app.example.com`        | Your production URL      | `docusaurus.config.ts`, `README.md`                 |
| `docs.example.com`       | Your docs URL            | `README.md`                                         |
| `your-email@domain.com`  | Your email               | `package.json`                                      |
| `https://yourdomain.com` | Your website             | `package.json`                                      |
| `Your Name / Company`    | Your name/company        | `package.json` (author, maintainers)                |

### Quick find-replace with sed

```bash
# Replace branding in all source files (preview first with --dry-run)
find . \( -name '*.tsx' -o -name '*.ts' -o -name '*.json' -o -name '*.md' -o -name '*.yml' -o -name '*.yaml' \) \
  -not -path '*/node_modules/*' -not -path '*/.turbo/*' -not -path '*/dist/*' \
  -not -path '*/.docusaurus/*' \
  -exec sed -i 's/nextjs-stack-template/my-project/g' {} +

# Repeat for other tokens
find . ... -exec sed -i 's/your-org/my-company/g' {} +
find . ... -exec sed -i 's/My App/My Project/g' {} +
find . ... -exec sed -i 's/Your Company/My Company/g' {} +
```

## Step 5: Secrets

Replace all development secrets before deploying:

```bash
# Strapi secrets — generate new ones
openssl rand -base64 24  # for APP_KEYS (repeat 4 times)
openssl rand -base64 24  # for ADMIN_JWT_SECRET
openssl rand -base64 24  # for JWT_SECRET
openssl rand -base64 16  # for API_TOKEN_SALT

# UI secrets
openssl rand -base64 32  # for BETTER_AUTH_SECRET
openssl rand -hex 32     # for STRAPI_PREVIEW_SECRET
```

Update these in:

- `apps/strapi/.env`
- `apps/ui/.env.local`

## Step 6: Strapi setup

1. Start Strapi locally: `pnpm dev:strapi`
2. Visit `http://localhost:1337/admin` and create admin account
3. Generate a **Read-only API token** in Settings → API Tokens
4. Paste it in `apps/ui/.env.local` as `STRAPI_REST_READONLY_API_KEY`
5. Edit locale settings and content as needed

## Step 7: Verify

```bash
pnpm lint          # ESLint
pnpm typecheck     # TypeScript
pnpm test          # Unit tests
pnpm build         # Production build
```

## Step 8: Remove template artifacts (optional)

Once everything works:

- Delete `plans/` directory (template planning documents)
- Delete `apps/ui/src/app/[locale]/dev/` route (showcase/component-overview pages)
- Remove showcase-specific Strapi components from dynamic zones
- Clean up seed data with your own content

## Summary checklist

- [ ] Replace 10 branding tokens (see table above)
- [ ] Update `package.json` author/maintainers
- [ ] Rotate all secrets (never use template defaults in production)
- [ ] Configure Strapi admin + API token
- [ ] Verify lint/typecheck/build pass
- [ ] Change repo remote
- [ ] Remove `plans/` and `dev/` pages when ready
