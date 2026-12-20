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

ENV PNPM_STORE_DIR="/pnpm/store"

# Installation with caching and frozen-lockfile
RUN \
    --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod=false

# Copy full source and build
COPY --from=prepare /app/out/full/ .
COPY turbo.json turbo.json

RUN turbo run build --filter=${WORKSPACE}

# ---
FROM node:24-slim AS runner
ARG APP
ENV NODE_ENV=production

RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-pip python3-numpy fonts-dejavu-core \
  && pip3 install --no-cache-dir --break-system-packages ezdxf \
  && rm -rf /var/lib/apt/lists/*

# Don't run production as root for security reasons
RUN groupadd --system --gid 1001 nodejs \
  && useradd --system --uid 1001 --gid nodejs worker

WORKDIR /app
COPY --from=builder --chown=worker:nodejs /app /app

USER worker
WORKDIR /app/apps/${APP}
EXPOSE 3004
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3004/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]

CMD ["node", "dist/index.js"]

