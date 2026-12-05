import type { Core } from "@strapi/strapi"

/**
 * Idempotent super admin bootstrap seeding.
 *
 * Creates the initial Super Admin user if no admin account exists yet.
 * Reads credentials from env vars STRAPI_ADMIN_INITIAL_EMAIL, _PASSWORD, etc.
 * Skips silently if any admin user already exists or if STRAPI_ADMIN_INITIAL_EMAIL
 * is not set.
 *
 * Guards:
 *   - Top-level try/catch — bootstrap never killed by this function
 *   - Uses admin service API first (getSuperAdmin, findOne), falls back to
 *     safe query-engine findMany (NOT findOne, which expects an ID, not a where)
 *   - Strictly checks all async steps before creating
 *   - Never falls back to strapi.db.query for user CREATE (bypasses password hashing)
 */
export const seedAdmin = async ({
  strapi,
}: {
  strapi: Core.Strapi
}): Promise<void> => {
  try {
    await doSeed(strapi)
  } catch (e) {
    strapi.log.error(
      "[seed-admin] Unexpected error during admin seeding",
      e instanceof Error ? e.message : String(e)
    )
  }
}

async function doSeed(strapi: Core.Strapi): Promise<void> {
  const email = process.env["STRAPI_ADMIN_INITIAL_EMAIL"]

  // Opt-in: skip if env var unset
  if (!email) {
    return
  }

  // ------- 1. Admin services availability check -------
  const adminServices = (strapi as any).admin?.services
  if (!adminServices) {
    strapi.log.warn("[seed-admin] Admin services not available — skipping")

    return
  }

  const userService = adminServices.user
  const roleService = adminServices.role

  if (!userService || !roleService) {
    strapi.log.warn(
      "[seed-admin] Admin user/role services not available — skipping"
    )

    return
  }

  // ------- 2. Guard: skip if any admin already exists -------
  let adminCount: number
  try {
    adminCount = await userService.count()
  } catch {
    strapi.log.warn("[seed-admin] Could not count admin users — skipping")

    return
  }

  if (adminCount > 0) {
    strapi.log.info("[seed-admin] Admin user already exists — skipping")

    return
  }

  // ------- 3. Resolve the Super Admin role -------
  let superAdminRole: null | { id: number } = null

  // Primary: Strapi v5 dedicated API (available from v5.53+)
  try {
    if (typeof roleService.getSuperAdmin === "function") {
      superAdminRole = await roleService.getSuperAdmin()
    }
  } catch {
    // fall through
  }

  // Secondary: admin service findOne with code field
  if (!superAdminRole) {
    try {
      if (typeof roleService.findOne === "function") {
        superAdminRole = await roleService.findOne({
          code: "strapi-super-admin",
        })
      }
    } catch {
      // fall through
    }
  }

  // Tertiary: query engine findMany with limit 1
  // NOTE: Must use findMany (not findOne) — entity-manager findOne expects a
  // primary key ID and throws "Undefined attribute level operator" on field names.
  if (!superAdminRole) {
    try {
      const roles = (await strapi.db.query("admin::role").findMany({
        where: { code: "strapi-super-admin" },
        limit: 1,
      })) as { id: number }[]
      superAdminRole = roles[0] ?? null
    } catch (e) {
      strapi.log.warn(
        "[seed-admin] Could not query super admin role",
        e instanceof Error ? e.message : String(e)
      )
    }
  }

  if (!superAdminRole) {
    strapi.log.warn(
      "[seed-admin] Super admin role not found — cannot seed admin user"
    )

    return
  }

  // ------- 4. Collect required env vars -------
  const password = process.env["STRAPI_ADMIN_INITIAL_PASSWORD"]

  if (!password) {
    strapi.log.warn(
      "[seed-admin] STRAPI_ADMIN_INITIAL_PASSWORD not set — cannot seed admin user"
    )

    return
  }

  const firstname = process.env["STRAPI_ADMIN_INITIAL_FIRSTNAME"] ?? "Admin"
  const lastname = process.env["STRAPI_ADMIN_INITIAL_LASTNAME"] ?? "User"
  const username =
    process.env["STRAPI_ADMIN_INITIAL_USERNAME"] ?? email.split("@", 1)[0]

  // ------- 5. Create the admin user -------
  // userService.create handles password hashing automatically.
  // MUST NOT fallback to strapi.db.query('admin::user').create() — the query
  // engine does NOT hash passwords, which would produce a login-broken admin.
  try {
    if (typeof userService.create !== "function") {
      strapi.log.error(
        "[seed-admin] userService.create is not a function — cannot seed"
      )

      return
    }

    await userService.create({
      email,
      password,
      firstname,
      lastname,
      username,
      isActive: true,
      roles: [superAdminRole.id],
    })

    strapi.log.info(
      `[seed-admin] Super admin user "${username}" (${email}) seeded successfully`
    )
  } catch (e) {
    strapi.log.error(
      "[seed-admin] Failed to seed admin user",
      e instanceof Error ? e.message : String(e)
    )
  }
}
