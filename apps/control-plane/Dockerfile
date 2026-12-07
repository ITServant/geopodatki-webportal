# Production Dockerfile for apps/control-plane (admin.geopodatki.si)
# Assumed to run from the root of the monorepo.

ARG APP=control-plane
ARG WORKSPACE=@repo/control-plane

FROM node:24-slim AS base

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME/bin:$PNPM_HOME:$PATH"
ENV PNPM_STORE_DIR="/pnpm/store"
RUN npm i -g pnpm@11.8.0

WORKDIR /app

# ---
FROM base AS prepare
ARG WORKSPACE

RUN pnpm add -g turbo@2.10.12

COPY . .

RUN turbo prune ${WORKSPACE} --docker

# ---
FROM base AS builder
ARG WORKSPACE
ARG APP

COPY .gitignore .gitignore
COPY --from=prepare /app/out/json/ .
COPY --from=prepare /app/out/pnpm-lock.yaml ./pnpm-lock.yaml
COPY --from=prepare /app/out/pnpm-workspace.yaml ./pnpm-workspace.yaml
COPY .npmrc ./.npmrc

RUN \
    --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm --filter @repo/control-plane... install --frozen-lockfile --ignore-scripts --prod=false

COPY --from=prepare /app/out/full/ .
COPY turbo.json turbo.json

ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter @repo/control-plane... build && rm -f /app/apps/${APP}/.next/standalone/.env /app/apps/${APP}/.next/standalone/.env.*

# ---
FROM node:24-slim AS runner
ARG APP
ENV NODE_ENV=production
ENV PORT=3003

RUN groupadd --system --gid 1001 nextjs \
  && useradd --system --uid 1001 --gid nextjs nextjs

WORKDIR /app

COPY --from=builder --chown=nextjs:nextjs /app/apps/${APP}/.next/standalone ./
COPY --from=builder --chown=nextjs:nextjs /app/apps/${APP}/.next/static ./apps/${APP}/.next/static

USER nextjs
WORKDIR /app/apps/${APP}
EXPOSE 3003
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3003/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]

CMD ["node", "server.js"]
