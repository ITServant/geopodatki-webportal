---
sidebar_position: 4
slug: /reference/deployment/coolify
---

# Coolify

[Coolify](https://coolify.io) is a self-hosted PaaS that deploys containers from
Git repositories or Docker Compose files. This starter ships a production
Compose file at the monorepo root:

```txt
docker-compose.prod.yml
```

It builds **ui** and **strapi** from the existing Dockerfiles and runs a managed
**PostgreSQL 16** database with a named volume, healthchecks, and env passthrough.

:::info Build from the monorepo root
Both Dockerfiles expect the full monorepo as build context (Turborepo pruning
needs `package.json`, `pnpm-lock.yaml`, and `turbo.json`). In Coolify, point the
build context to the repository root and reference
`docker-compose.prod.yml`, which already sets `context: .`
:::

## Deploy via Docker Compose (app → Docker Compose)

1. Create a new **Application** in Coolify and connect the Git repository.
2. Set the **Build Pack** to `Docker Compose`.
3. Coolify picks up `docker-compose.prod.yml` at the repository root.
4. Add the required environment variables in the Coolify UI (see below).
5. Deploy. Coolify builds both containers and starts the database.

## Env Variables

Except `db` (which only needs `DATABASE_*`), every value is interpolated through
`${VAR}` from the environment Coolify injects. The compose file **fails fast**
when a secret is missing (`:?`), so half-configured deployments are caught early.

Required in production:

| Variable                                                       | Purpose                                                                         |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `APP_KEYS`, `API_TOKEN_SALT`, `ADMIN_JWT_SECRET`, `JWT_SECRET` | Strapi admin/auth secrets (same keys as `apps/strapi/.env.example`)             |
| `DATABASE_USERNAME`, `DATABASE_PASSWORD`, `DATABASE_NAME`      | Postgres credentials used by both `db` and `strapi`                             |
| `APP_PUBLIC_URL`                                               | Public UI URL (used for SEO metadata)                                           |
| `CLIENT_URL`                                                   | Public UI URL as seen by Strapi (revalidation callbacks)                        |
| `STRAPI_URL`                                                   | UI → Strapi URL. Defaults to the internal Docker network (`http://strapi:1337`) |
| `STRAPI_REST_READONLY_API_KEY`                                 | Read-only API key for UI → Strapi REST calls                                    |
| `STRAPI_REVALIDATE_SECRET`                                     | Strapi → UI revalidation bearer secret (must match)                             |
| `BETTER_AUTH_SECRET`                                           | Auth session secret for the UI                                                  |

Override the defaults (e.g. `SENTRY_DSN`, `STRAPI_CDN_PURGE_SECRET`,
`NEXT_PUBLIC_ENABLE_LIQUID_GLASS`) in the Coolify env editor — every `${VAR}`
in the file is a supported override.

## Object Storage (recommended)

Strapi uploads are stored on the container filesystem by default. Use an
S3-compatible bucket (Coolify **MinIO** instance, Backblaze B2, AWS S3) and set
the `upload` provider config so media survive container rebuilds. See
[Strapi upload provider config](../../strapi/docker-build.md) and
`apps/strapi/config/plugins/upload.ts`.

## Ports

The compose file only `expose`s ports on the internal network; Coolify publishes
them via its proxy. Set the domains in Coolify so `APP_PUBLIC_URL` and
`CLIENT_URL` match the published URLs.

## Related Documentation

- [Deployment Overview](./overview.md)
- [UI Docker Build](../../ui/docker-build.md)
- [Strapi Docker Build](../../strapi/docker-build.md)
