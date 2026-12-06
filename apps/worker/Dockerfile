# This is PRODUCTION Dockerfile for apps/worker in Turborepo.
# It's assumed that this Dockerfile is run from the root of the monorepo.

ARG APP=worker
ARG WORKSPACE=@repo/worker

FROM node:24-slim AS base

# Install pnpm globally
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME/bin:$PNPM_HOME:$PATH"
RUN npm i -g pnpm@11.8.0

WORKDIR /app

# ---
FROM base AS prepare
ARG WORKSPACE

RUN pnpm add -g turbo@2.10.12

COPY . .

# Prune the workspace for worker
RUN turbo prune ${WORKSPACE} --docker

# ---
FROM base AS builder
ARG WORKSPACE
ARG APP

RUN pnpm add -g turbo@2.10.12

# First install dependencies (as they change less often)
COPY .gitignore .gitignore
COPY --from=prepare /app/out/json/ .
COPY --from=prepare /app/out/pnpm-lock.yaml ./pnpm-lock.yaml
COPY --from=prepare /app/out/pnpm-workspace.yaml ./pnpm-workspace.yaml
COPY .npmrc ./.npmrc

# Installation with caching and frozen-lockfile
RUN \
    --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile

# Copy full source and build
COPY --from=prepare /app/out/full/ .
COPY turbo.json turbo.json

RUN turbo run build --filter=${WORKSPACE}

# ---
FROM node:24-alpine AS runner
ARG APP
ENV NODE_ENV=production

RUN apk add --no-cache python3 py3-pip \
  && pip3 install --no-cache-dir --break-system-packages ezdxf

# Don't run production as root for security reasons
RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 worker

WORKDIR /app
COPY --from=builder --chown=worker:nodejs /app /app

USER worker
WORKDIR /app/apps/${APP}

CMD ["node", "dist/index.js"]

