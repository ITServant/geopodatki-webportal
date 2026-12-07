# This is PRODUCTION Dockerfile for Next.js in Turborepo.
# It's assumed that this Dockerfile is run from the root of the monorepo.

# Related references:
# - https://github.com/vercel/turbo/blob/main/examples/with-docker/apps/web/Dockerfile
# - https://turborepo.com/docs/guides/tools/docker

# Customize APP (name of folder in /apps) and WORKSPACE (name from package.json) to match this app
ARG APP=ui
ARG WORKSPACE=@repo/ui

# The reason is that Debian (slim image) uses glibc that has faster runtime performance.
# https://edu.chainguard.dev/chainguard/chainguard-images/about/images-compiled-programs/glibc-vs-musl/#high-level-differences-between-glibc-and-musl
FROM node:24-slim AS base

# Install pnpm globally and point store at the BuildKit cache mount
ENV PNPM_HOME="/pnpm"
ENV PNPM_STORE_DIR="/pnpm/store"
ENV PATH="$PNPM_HOME/bin:$PNPM_HOME:$PATH"
RUN npm i -g pnpm@11.8.0 turbo@2.10.12

# Set working directory
WORKDIR /app

# ---
FROM base AS prepare
ARG WORKSPACE

COPY . .

# Deploy guard: fail if template names not customised (Coolify has no pre-deploy hook)
RUN ! grep -q 'name: nextjs-stack-template' docker-compose.prod.yml \
  && ! grep -q '"nextjs-stack-template"' package.json \
  || { echo "FAIL: template name not renamed"; exit 1; }

# see https://turbo.build/repo/docs/reference/command-line-reference#turbo-prune---scopetarget
RUN turbo prune ${WORKSPACE} --docker

# ---
FROM base AS builder

# First install dependencies (as they change less often)
COPY .gitignore .gitignore
COPY --from=prepare /app/out/json/ .
COPY --from=prepare /app/out/pnpm-lock.yaml ./pnpm-lock.yaml
COPY --from=prepare /app/out/pnpm-workspace.yaml ./pnpm-workspace.yaml
# .npmrc is NOT part of turbo prune output — must copy explicitly for pnpm hoisting config
COPY .npmrc ./.npmrc

# Installation with caching and frozen-lockfile
# Force installation of all dependencies including devDependencies (--prod=false)
# regardless of whether NODE_ENV=production is passed at build time.
RUN \
    --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm --filter @repo/ui... install --frozen-lockfile --ignore-scripts --prod=false

# Build the project and its dependencies
COPY --from=prepare /app/out/full/ .
COPY turbo.json turbo.json

# Set Next.js to output standalone build recommended for Docker
ENV NEXT_OUTPUT=standalone

# BetterAuth secret is required even during build for BetterAuth to work properly (Error [MissingSecretError]: Please define a `secret` in production)
# We use dummy secret at build, real one at runtime
ENV BETTER_AUTH_SECRET=dummy-build-secret

# Optionally, pass all required information at build time to prebuild pages
ARG APP_PUBLIC_URL
ARG STRAPI_URL
ARG STRAPI_REST_READONLY_API_KEY # Sensitive data should not be used in the ARG or ENV commands!
ARG NEXT_PUBLIC_APP_SLUG=geopodatki
ARG NEXT_PUBLIC_TILES_BASE_URL
ARG NEXT_PUBLIC_MAP_GLYPHS_URL
ARG NEXT_PUBLIC_SENTRY_DSN
ARG NEXT_PUBLIC_ENABLE_LIQUID_GLASS
ENV APP_PUBLIC_URL=${APP_PUBLIC_URL}
ENV STRAPI_URL=${STRAPI_URL}
ENV STRAPI_REST_READONLY_API_KEY=${STRAPI_REST_READONLY_API_KEY}
ENV NEXT_PUBLIC_APP_SLUG=${NEXT_PUBLIC_APP_SLUG}
ENV NEXT_PUBLIC_TILES_BASE_URL=${NEXT_PUBLIC_TILES_BASE_URL}
ENV NEXT_PUBLIC_MAP_GLYPHS_URL=${NEXT_PUBLIC_MAP_GLYPHS_URL}
ENV NEXT_PUBLIC_SENTRY_DSN=${NEXT_PUBLIC_SENTRY_DSN}
ENV NEXT_PUBLIC_ENABLE_LIQUID_GLASS=${NEXT_PUBLIC_ENABLE_LIQUID_GLASS}

RUN pnpm --filter @repo/ui... build && rm -f /app/apps/${APP}/.next/standalone/.env /app/apps/${APP}/.next/standalone/.env.*

# ---
FROM node:24-slim AS runner
ARG APP
ENV NODE_ENV=production

# Don't run production as root for security reasons
RUN groupadd --system --gid 1001 nextjs \
  && useradd --system --uid 1001 --gid nextjs nextjs

WORKDIR /app

COPY --from=builder --chown=nextjs:nextjs /app/apps/${APP}/.next/standalone ./
COPY --from=builder --chown=nextjs:nextjs /app/apps/${APP}/.next/static ./apps/${APP}/.next/static
COPY --from=builder --chown=nextjs:nextjs /app/apps/${APP}/public ./apps/${APP}/public
COPY --from=builder --chown=nextjs:nextjs /app/apps/${APP}/content ./apps/${APP}/content
COPY --from=builder --chown=nextjs:nextjs /app/apps/${APP}/data ./apps/${APP}/data

USER nextjs
WORKDIR /app/apps/${APP}
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "server.js"]
