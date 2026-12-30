# This is PRODUCTION Dockerfile for apps/worker in Turborepo.
# It's assumed that this Dockerfile is run from the root of the monorepo.

ARG APP=worker
ARG WORKSPACE=@repo/worker

FROM node:24-slim AS base

# Install pnpm and turbo once globally
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME/bin:$PNPM_HOME:$PATH"
ENV PNPM_STORE_DIR="/pnpm/store"
RUN npm i -g pnpm@11.8.0 turbo@2.10.12

WORKDIR /app

# ---
FROM base AS prepare
ARG WORKSPACE

COPY . .

# Prune the workspace for worker
RUN turbo prune ${WORKSPACE} --docker

# ---
FROM base AS builder
ARG WORKSPACE
ARG APP

# First install dependencies (as they change less often)
COPY .gitignore .gitignore
COPY --from=prepare /app/out/json/ .
COPY --from=prepare /app/out/pnpm-lock.yaml ./pnpm-lock.yaml
COPY --from=prepare /app/out/pnpm-workspace.yaml ./pnpm-workspace.yaml
COPY .npmrc ./.npmrc

# Installation with caching and frozen-lockfile, scoped to worker graph
RUN \
    --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm --filter @repo/worker... install --frozen-lockfile --ignore-scripts --prod=false

# Copy full source and build
COPY --from=prepare /app/out/full/ .
COPY turbo.json turbo.json

RUN turbo run build --filter=${WORKSPACE}

# Strip devDependencies offline using the pnpm store populated above, then remove build-only sources.
# Note: `pnpm deploy --legacy` fails here because several @itservant/mod-* packages declare
# @itservant/core as a peerDependency + devDependency (workspace:*), so legacy deploy tries to
# fetch it from npmjs and --prod install drops its workspace symlink. Re-link it at root so Node
# ESM resolution finds it for all workspace modules.
RUN \
    --mount=type=cache,id=pnpm,target=/pnpm/store \
    rm -rf node_modules apps/*/node_modules packages/*/node_modules \
    && CI=true pnpm --filter ${WORKSPACE}... install --frozen-lockfile --ignore-scripts --prod --offline \
    && mkdir -p node_modules/@itservant \
    && ln -sfn ../../packages/core node_modules/@itservant/core \
    && rm -rf \
      apps/${APP}/src \
      apps/${APP}/.turbo \
      packages/*/src \
      packages/*/.turbo \
      packages/*/__tests__ \
      .turbo \
      turbo.json \
      packages/eslint-config \
      packages/semantic-release-config \
      packages/typescript-config

# ---
FROM node:24-slim AS runner
ARG APP
ENV NODE_ENV=production
ENV XDG_CACHE_HOME=/tmp/.cache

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

