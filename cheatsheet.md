# pnpm Monorepo Cheatsheet

> **Purpose:** A comprehensive guide for developers transitioning from `npm` to `pnpm` workspaces in a Turborepo monorepo. Designed for the `nextjs-stack-template` stack.

---

## Table of Contents

1. [Why pnpm?](#1-why-pnpm)
2. [Installation & Setup](#2-installation--setup)
3. [Package Management](#3-package-management)
4. [Workspace Commands](#4-workspace-commands)
5. [Turborepo Pipeline](#5-turborepo-pipeline)
6. [Docker Workflow](#6-docker-workflow)
7. [Troubleshooting](#7-troubleshooting)
8. [Production Builds](#8-production-builds)
9. [Template Duplication](#9-template-duplication)

---

## 1. Why pnpm?

### npm vs pnpm: Key Differences

| Concept | npm | pnpm |
|---------|-----|------|
| **Package installation** | `npm install` | `pnpm install` |
| **Adding a dependency** | `npm install lodash` | `pnpm add lodash` |
| **Dev dependency** | `npm install --save-dev vitest` | `pnpm add -D vitest` |
| **Global package** | `npm install -g turbo` | `pnpm add -g turbo` |
| **Running scripts** | `npm run dev` | `pnpm dev` (no `run` needed!) |
| **Node_modules structure** | Nested (flat hoisted) | Strict (content-addressable store) |
| **Disk space** | Copies per project | Single store + hard links |
| **Workspaces** | `npm workspaces` | `pnpm workspaces` (built-in) |
| **Lockfile** | `package-lock.json` | `pnpm-lock.yaml` |

### Why pnpm was chosen for this project

1. **Strict dependency isolation** — packages can only access what they explicitly declare in their `package.json`. This prevents "phantom dependencies" that work locally but break in CI.
2. **Content-addressable store** — all packages are stored centrally in `~/.local/share/pnpm/store` and hard-linked into projects. This saves enormous disk space when working with multiple projects.
3. **Workspace protocol** — `"@repo/ui": "workspace:*"` ensures local packages are always resolved from the workspace, never from npm registry.
4. **Speed** — pnpm is significantly faster than npm for installs, especially in CI with caching.

> **⚠️ Never use `npm` in this project!** The `preinstall` script in `package.json` enforces this: `"preinstall": "npx only-allow pnpm"`. If you accidentally run `npm install`, it will fail with a clear error message.

---

## 2. Installation & Setup

### First Time Setup

```bash
# 1. Clone the repository
git clone https://github.com/notum-cz/strapi-next-monorepo-starter
cd nextjs-stack-template

# 2. Install dependencies (this also runs the postinstall hook)
pnpm install

# 3. Start development
pnpm dev
```

### What `pnpm install` Does

1. Reads `pnpm-workspace.yaml` to discover all workspace packages
2. Installs all dependencies into the central store (`~/.local/share/pnpm/store`)
3. Creates `node_modules` with symlinks to the store
4. Resolves workspace packages via `workspace:*` protocol
5. Runs the `postinstall` script: copies `.env.example` files to `.env` for all apps
6. Runs `lefthook install` (via `prepare` script) to set up git hooks

### Node.js Version

```bash
# This project requires Node.js ^24.0.0
node --version  # Should be >= 24.0.0

# If you use nvm:
nvm use

# The .nvmrc file specifies the version
```

### pnpm Version

```bash
# This project uses pnpm 11.8.0
pnpm --version

# To install a specific version:
npm install -g pnpm@11.8.0

# Or use corepack (recommended):
corepack enable
corepack install
```

---

## 3. Package Management

### Adding Dependencies

```bash
# Add to the root workspace (devDependency)
pnpm add -w -D typescript

# Add to a specific workspace package
pnpm --filter @repo/ui add zod
pnpm --filter @repo/ui add -D vitest        # dev dependency
pnpm --filter @repo/ui add -D @types/react  # peer/dev dependency

# Add to multiple workspaces at once
pnpm --filter @repo/ui --filter @repo/strapi add zod

# Add a package from the workspace
pnpm --filter @repo/ui add @repo/design-system  # Resolves to workspace:*
```

### Removing Dependencies

```bash
# Remove from root
pnpm -w remove turbo

# Remove from a specific workspace
pnpm --filter @repo/ui remove zod

# Remove from multiple workspaces
pnpm --filter @repo/ui --filter @repo/strapi remove lodash
```

### Updating Dependencies

```bash
# Update all dependencies (respects semver ranges)
pnpm up

# Update in a specific workspace
pnpm --filter @repo/ui up next

# Update to latest (ignores semver ranges)
pnpm up --latest

# Check for outdated packages
pnpm outdated
```

### Important: The `workspace:*` Protocol

When you install a local package that's part of the workspace, pnpm automatically uses the `workspace:*` protocol:

```json
// package.json
{
  "dependencies": {
    "@repo/design-system": "workspace:*",  // Always resolves to local workspace
    "@repo/logging": "workspace:*",
    "next": "16.2.11"                      // Regular npm dependency
  }
}
```

- `workspace:*` means "use the version from the workspace, whatever it is"
- When publishing, `workspace:*` is automatically replaced with the actual version
- Never change `workspace:*` to a semver range — this would break the local resolution

### Common npm → pnpm Translation Table

| npm Command | pnpm Equivalent | Notes |
|-------------|-----------------|-------|
| `npm install` | `pnpm install` | `pnpm i` also works |
| `npm install pkg` | `pnpm add pkg` | |
| `npm install -D pkg` | `pnpm add -D pkg` | |
| `npm install -g pkg` | `pnpm add -g pkg` | |
| `npm uninstall pkg` | `pnpm remove pkg` | Or `pnpm rm pkg` |
| `npm update` | `pnpm update` | Or `pnpm up` |
| `npm run build` | `pnpm build` | pnpm auto-detects scripts |
| `npm run dev` | `pnpm dev` | |
| `npm run test` | `pnpm test` | |
| `npm exec` | `pnpm exec` | Run a command in project context |
| `npm ci` | `pnpm install --frozen-lockfile` | CI-specific install |
| `npm ls` | `pnpm ls` | List installed packages |
| `npm outdated` | `pnpm outdated` | Check for outdated packages |
| `npm audit` | `pnpm audit` | Security audit |
| `npm cache clean` | `pnpm store prune` | Clean store |

---

## 4. Workspace Commands

### Running Scripts

```bash
# Run a script in all workspaces
pnpm -r build

# Run a script in a specific workspace
pnpm --filter @repo/ui build

# Run a script in multiple workspaces
pnpm --filter @repo/ui --filter @repo/strapi build

# Run a script only in workspaces that have changed since the last commit
pnpm --filter=[changed] build

# Exclude a workspace
pnpm --filter @repo/ui --filter !@repo/docs build

# Run a script from the root package.json
pnpm build       # Equivalent to: turbo run build
pnpm dev         # Equivalent to: turbo run dev
pnpm lint        # Equivalent to: turbo run lint
```

### Available Root Scripts

```bash
pnpm dev              # Start all apps in dev mode
pnpm dev:ui           # Start Next.js only
pnpm dev:strapi       # Start Strapi only
pnpm dev:docs         # Start Docusaurus docs on port 3300
pnpm build            # Build all apps
pnpm build:ui         # Build Next.js only
pnpm build:strapi     # Build Strapi only
pnpm lint             # Lint all packages
pnpm typecheck        # TypeScript type checking
pnpm test             # Run all tests
pnpm test:ui          # UI tests only
pnpm test:strapi      # Strapi tests only
pnpm format           # Format code with Prettier
pnpm generate:types   # Regenerate Strapi TypeScript types
pnpm seed:import      # Import Strapi seed data
pnpm seed:export      # Export Strapi data
pnpm commit           # Interactive Commitizen commit
```

### Filtering Syntax

```bash
# Basic filter
pnpm --filter @repo/ui dev

# Filter by directory
pnpm --filter ./apps/ui dev

# Filter by glob pattern
pnpm --filter "apps/*" build

# Filter by dependency relationship
pnpm --filter "...@repo/ui" build  # @repo/ui and its dependencies
pnpm --filter "@repo/ui..." build  # @repo/ui and its dependents

# Exclude
pnpm --filter "!@repo/docs" build
```

---

## 5. Turborepo Pipeline

### How Turborepo Works

`turbo.json` defines the task pipeline:

```json
{
  "tasks": {
    "build": {
      "dependsOn": ["^build"],  // Build dependencies first
      "outputs": [".next/**", "dist/**"]
    },
    "dev": {
      "dependsOn": ["@repo/shared-data#build", "@repo/design-system#build"],
      "cache": false,
      "persistent": true
    },
    "lint": {
      "dependsOn": ["^lint"]
    },
    "test": {
      "dependsOn": ["^build"]
    }
  }
}
```

- `^build` means "run build in all dependencies before building this package"
- Tasks without `dependsOn` run in parallel
- `cache: false` skips caching (useful for dev servers)
- `persistent: true` means the task never completes (dev servers)

### Caching

```bash
# Turborepo caches build outputs by default
# The cache is stored in .turbo/

# Clear the cache
pnpm exec turbo clean

# Run without cache
pnpm exec turbo build --no-cache

# Remote caching (requires Vercel account)
pnpm exec turbo build --remote-cache
```

### Dependency Graph

Visualize the dependency graph:

```bash
pnpm exec turbo build --graph
# Opens a browser with the dependency graph
```

---

## 6. Docker Workflow

### Starting Strapi with Docker

```bash
# Start PostgreSQL and Strapi
pnpm dev:strapi

# This runs the Strapi dev script, which:
# 1. Starts the Docker containers (PostgreSQL + optional imgproxy)
# 2. Runs Strapi migrations
# 3. Starts the Strapi dev server on port 1337
```

### Docker Compose

```bash
# The Strapi app has its own docker-compose.yml
cd apps/strapi

# Start services
docker compose up -d

# View logs
docker compose logs -f

# Stop services
docker compose down

# Stop and remove volumes (resets database)
docker compose down -v
```

### Docker Services

| Service | Image | Port | Purpose |
|---------|-------|------|---------|
| PostgreSQL | postgres:16-alpine | 5432 | Database |
| imgproxy | darthsim/imgproxy | 8080 | Image optimization (optional) |

### Database Management

```bash
# Connect to PostgreSQL CLI
docker compose exec db psql -U strapi -d strapi

# Backup database
docker compose exec db pg_dump -U strapi strapi > backup.sql

# Restore database
cat backup.sql | docker compose exec -T db psql -U strapi strapi

# Reset database (Strapi will re-run migrations on restart)
docker compose down -v
pnpm dev:strapi
```

### Docker Logs

```bash
# Tail logs
docker compose logs -f

# Tail Strapi logs only
docker compose logs -f strapi

# Tail PostgreSQL logs
docker compose logs -f db

# Last 100 lines
docker compose logs --tail=100
```

---

## 7. Troubleshooting

### Common Issues & Solutions

#### Issue 1: `ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL` @repo/ui:dev:1

```
❯  @repo/ui:dev: error: No schema found for locale "en"
```

**Solution:** Ensure Strapi is running and has the required locales configured. Start Strapi first, then the UI.

**Fix:**
```bash
# Start Strapi first
pnpm dev:strapi

# In another terminal, start UI
pnpm dev:ui
```

#### Issue 2: `Module not found: Can't resolve '@repo/design-system'`

**Solution:** The design system package hasn't been built yet. Run the build command for dependencies.

**Fix:**
```bash
pnpm --filter @repo/design-system build
# Or run the full build
pnpm build
```

#### Issue 3: `pnpm: command not found`

**Solution:** pnpm is not installed.

**Fix:**
```bash
# Using npm
npm install -g pnpm@11.8.0

# Using corepack (recommended for Node.js >= 24)
corepack enable
corepack install
```

#### Issue 4: `Lockfile is up to date, resolution step is skipped`

**Solution:** This is normal behavior for pnpm. The lockfile is fresh and doesn't need updating.

#### Issue 5: `ERR_PNPM_OUTDATED_LOCKFILE` — Lockfile is not compatible with current pnpm version

**Solution:** The lockfile was generated by a different pnpm version.

**Fix:**
```bash
# Update lockfile format
pnpm install --lockfile-only
```

#### Issue 6: Strapi won't start — database connection refused

**Solution:** Docker containers are not running.

**Fix:**
```bash
# Check if Docker is running
docker ps

# Start containers
docker compose -f apps/strapi/docker-compose.yml up -d
```

#### Issue 7: `Error: Cannot find module 'pino-pretty'`

**Solution:** The `pino-pretty` package is listed in `serverExternalPackages` in `next.config.mjs` and must be available.

**Fix:**
```bash
pnpm install --frozen-lockfile
```

#### Issue 8: TypeScript errors after pulling latest changes

**Solution:** Strapi types may be out of sync.

**Fix:**
```bash
pnpm generate:types
```

### Clearing Caches

```bash
# Clear pnpm store cache
pnpm store prune

# Clear Turborepo cache
pnpm exec turbo clean

# Clear Next.js cache
rm -rf apps/ui/.next/cache

# Clear all node_modules (use the script)
bash scripts/utils/rm-modules.sh

# Clear all .next caches (use the script)
bash scripts/utils/rm-next-cache.sh

# Clear everything and reinstall
bash scripts/utils/rm-all.sh
pnpm install
```

### Reinstalling from Scratch

```bash
# Complete clean reinstall
bash scripts/utils/rm-all.sh  # Removes all node_modules + .next
pnpm install                   # Reinstall everything
pnpm build                     # Build everything
```

---

## 8. Production Builds

### Building for Production

```bash
# Build all apps
pnpm build

# Build specific apps
pnpm build:ui
pnpm build:strapi

# Build UI as static export
pnpm build:ui:static
```

### Production Build Checklist

Before deploying, run these checks:

```bash
# 1. Lint
pnpm lint

# 2. TypeScript type checking
pnpm typecheck

# 3. Run tests
pnpm test

# 4. Build
pnpm build

# 5. If any errors, fix them in order (lint → typecheck → test → build)
```

### CI/CD

The project uses semantic-release for automated versioning. The CI pipeline:

1. Runs `pnpm install --frozen-lockfile`
2. Runs `pnpm lint`
3. Runs `pnpm typecheck`
4. Runs `pnpm test`
5. Runs `pnpm build`
6. If on main branch, runs semantic-release to publish

### Environment Variables in Production

```bash
# Ensure these are set in your production environment:
# (Refer to turbo.json globalEnv for the complete list)

# Core
APP_PUBLIC_URL=https://yourdomain.com
STRAPI_URL=https://your-strapi-instance.com
STRAPI_REST_READONLY_API_KEY=your_key

# Auth
BETTER_AUTH_SECRET=your_secret
STRAPI_PREVIEW_SECRET=preview_secret

# Optional
SENTRY_DSN=your_sentry_dsn
IMGPROXY_URL=https://your-imgproxy-instance.com
```

---

## Appendix A: Useful pnpm Commands Reference

```bash
# === INSTALLATION ===
pnpm install                  # Install all dependencies
pnpm install --frozen-lockfile # CI install (fails if lockfile changes)
pnpm install --offline        # Install from cache only

# === ADDING/REMOVING ===
pnpm add pkg                  # Add dependency
pnpm add -D pkg               # Add dev dependency
pnpm add -g pkg               # Add global dependency
pnpm remove pkg               # Remove dependency
pnpm up                       # Update all dependencies
pnpm up pkg                   # Update specific package

# === WORKSPACE ===
pnpm -w                       # Run in root workspace
pnpm --filter pkg             # Run in specific workspace
pnpm -r                       # Run in all workspaces recursively
pnpm exec                     # Execute a command in project context

# === STORE MANAGEMENT ===
pnpm store path               # Show store path
pnpm store status             # Check store integrity
pnpm store prune              # Remove unused packages from store

# === INFORMATION ===
pnpm ls                       # List installed packages
pnpm ls --depth=0             # List top-level packages only
pnpm outdated                 # Check for outdated packages
pnpm audit                    # Security audit
pnpm why pkg                  # Show why a package is installed

# === CONFIGURATION ===
pnpm config list              # Show pnpm configuration
pnpm config get store-dir     # Get store directory path
pnpm config set store-dir /path  # Set store directory
```

## Appendix B: File Structure Quick Reference

```bash
# This project's key files:
/
├── pnpm-workspace.yaml    # Workspace definitions
├── turbo.json              # Turborepo pipeline
├── package.json            # Root scripts & dependencies
├── pnpm-lock.yaml          # Lockfile (don't edit manually)
├── .nvmrc                  # Node.js version
├── lefthook.yml            # Git hooks
├── commitlint.config.js    # Commit message linting
├── tsconfig.json           # Root TypeScript config
├── eslint.config.mjs       # Root ESLint config
├── prettier.config.mjs     # Prettier config
├── .czrc                   # Commitizen config
├── AGENTS.md               # Agent instructions (mirrored as CLAUDE.md)
└── CLAUDE.md               # AI agent instructions
```

## 9. Template Duplication

Quick reference for adapting this template to a new project. Full guide: [Duplication Guide](apps/docs/docs/getting-started/duplication.md).

### One-liner find-replace

```bash
# Replace repo name
find . \( -name '*.tsx' -o -name '*.ts' -o -name '*.json' -o -name '*.md' \) \
  -not -path '*/node_modules/*' -not -path '*/.turbo/*' \
  -exec sed -i 's/nextjs-stack-template/NEW-NAME/g' {} +

# Replace GitHub org
find . \( -name '*.tsx' -o -name '*.ts' -o -name '*.json' -o -name '*.md' \) \
  -not -path '*/node_modules/*' -not -path '*/.turbo/*' \
  -exec sed -i 's/your-org/YOUR-ORG/g' {} +

# Replace branding
find . \( -name '*.tsx' -o -name '*.ts' -o -name '*.json' -o -name '*.md' \) \
  -not -path '*/node_modules/*' -not -path '*/.turbo/*' \
  -exec sed -i 's/My App/YOUR APP NAME/g' {} +
```

### Post-duplication verification

```bash
pnpm lint          # Verify no broken imports
pnpm typecheck     # Type safety
pnpm test          # Unit tests
pnpm build         # Production build
```

### Generate new secrets

```bash
openssl rand -base64 24  # APP_KEYS (×4)
openssl rand -base64 24  # JWT secrets
openssl rand -hex 32     # STRAPI_PREVIEW_SECRET
openssl rand -base64 32  # BETTER_AUTH_SECRET
```

---

*Last updated: 2026-09-15*
*For the complete list of commands, see the [Commands Reference](apps/docs/docs/reference/commands.md)*