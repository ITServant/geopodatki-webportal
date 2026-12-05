# This is PRODUCTION Dockerfile for Strapi in Turborepo.
# It's assumed that this Dockerfile is run from the root of the monorepo.

# Related references:
# - https://docs.strapi.io/dev-docs/installation/docker#production-dockerfile
# - https://github.com/vercel/turbo/blob/main/examples/with-docker/apps/api/Dockerfile

# Customize APP (name of folder in /apps) and WORKSPACE (name from package.json) to match this app
ARG APP=strapi
ARG WORKSPACE=@repo/strapi

FROM node:24-alpine AS base

RUN apk update && apk add --no-cache build-base gcc autoconf automake zlib-dev libpng-dev vips-dev git > /dev/null 2>&1

# Install pnpm globally and point store at the BuildKit cache mount
ENV PNPM_HOME="/pnpm"
ENV PNPM_STORE_DIR="/pnpm/store"
ENV PATH="$PNPM_HOME/bin:$PNPM_HOME:$PATH"
RUN npm i -g pnpm@11.8.0 turbo@2.10.12 node-gyp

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

ARG APP

# First install dependencies (as they change less often)
COPY .gitignore .gitignore
COPY --from=prepare /app/out/json/ .
COPY --from=prepare /app/out/pnpm-lock.yaml ./pnpm-lock.yaml
COPY --from=prepare /app/out/pnpm-workspace.yaml ./pnpm-workspace.yaml
# .npmrc is NOT part of turbo prune output — must copy explicitly for pnpm hoisting config
COPY .npmrc ./.npmrc

# Override NODE_ENV for build stage to install all dependencies including devDependencies
# They (typescrip, tailwindcss etc.) are needed during build and pnpm would skip them from the start
ENV NODE_ENV=development

# see https://github.com/moby/buildkit/blob/master/frontend/dockerfile/docs/reference.md#run---mounttypecache
RUN \
    --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm --filter @repo/strapi... install --frozen-lockfile --ignore-scripts --prod=false

ENV PATH=/app/apps/${APP}/node_modules/.bin:$PATH

# Build the project and its dependencies
COPY --from=prepare /app/out/full/ .
COPY turbo.json turbo.json

RUN NODE_ENV=development NODE_OPTIONS=--max-old-space-size=3072 pnpm --filter @repo/strapi... build \
  && find /app -name .turbo -type d -prune -exec rm -rf {} +

# Remove devDependencies after build to reduce image size
# RUN pnpm prune --prod

# ---
FROM node:24-alpine AS runner

RUN apk update && apk add --no-cache vips-dev bash

ARG APP
ARG NODE_ENV=production
ENV NODE_ENV=${NODE_ENV}

# Don't run production as root
RUN addgroup --system --gid 1001 strapi
RUN adduser --system --uid 1001 strapi

WORKDIR /app
COPY --from=builder --chown=strapi:strapi /app /app

ENV PATH=/app/apps/${APP}/node_modules/.bin:$PATH

USER strapi
WORKDIR /app/apps/${APP}
EXPOSE ${PORT:-1337}
CMD ["node", "scripts/seed-runner.mjs", "start"]
