#!/usr/bin/env node
/**
 * Host-only break-glass CLI for enrolling a Passkey for an allowlisted admin email.
 * Run via SSH on the server:
 *   DATABASE_URL_APP=... ADMIN_BASE_URL=https://admin.geopodatki.si \
 *     node scripts/admin-passkey-enroll.mjs anzi.sluga@gmail.com [--verify-email]
 */
import crypto from "node:crypto"
import { pathToFileURL } from "node:url"

import pg from "pg"

function parseArgs(argv) {
  const email = argv.find((a) => !a.startsWith("--"))?.trim().toLowerCase()
  const verifyEmail = argv.includes("--verify-email")
  return { email, verifyEmail }
}

async function main() {
  const { email, verifyEmail } = parseArgs(process.argv.slice(2))
  if (!email || !email.includes("@")) {
    throw new Error(
      "Usage: node scripts/admin-passkey-enroll.mjs <admin-email> [--verify-email]"
    )
  }

  const dbUrl = process.env.DATABASE_URL_APP?.trim()
  if (!dbUrl) {
    throw new Error("DATABASE_URL_APP is required")
  }
  const baseUrl = (
    process.env.ADMIN_BASE_URL ??
    process.env.CONTROL_PLANE_URL ??
    "https://admin.geopodatki.si"
  ).replace(/\/$/, "")

  const pool = new pg.Pool({ connectionString: dbUrl })
  try {
    const userRes = await pool.query(
      `SELECT id, email, role, "emailVerified"
       FROM public."user"
       WHERE lower(trim(email)) = $1
       LIMIT 1`,
      [email]
    )
    const user = userRes.rows[0]
    if (!user) {
      throw new Error(`Admin user not found: ${email}`)
    }
    if (String(user.role ?? "").toLowerCase() !== "admin") {
      throw new Error(
        `Refusing break-glass enrollment: user ${email} has role='${String(user.role)}' (expected 'admin')`
      )
    }

    if (verifyEmail && !user.emailVerified) {
      await pool.query(
        `UPDATE public."user" SET "emailVerified" = true, "updatedAt" = now() WHERE id = $1`,
        [user.id]
      )
      console.log(`Marked emailVerified=true for ${email}`)
    }

    const token = crypto.randomBytes(24).toString("base64url")
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000)
    const verificationId = crypto.randomUUID()
    await pool.query(
      `INSERT INTO public."verification" (id, identifier, value, "expiresAt", "createdAt", "updatedAt")
       VALUES ($1, $2, $3, $4, now(), now())`,
      [
        verificationId,
        token,
        JSON.stringify({ email, pending_role: "admin", break_glass: true }),
        expiresAt,
      ]
    )

    const enrollUrl = `${baseUrl}/api/auth/magic-link/verify?token=${encodeURIComponent(token)}&callbackURL=${encodeURIComponent("/")}`
    console.log(
      JSON.stringify({
        ok: true,
        email,
        userId: user.id,
        expiresAt: expiresAt.toISOString(),
        enrollUrl,
      })
    )
  } finally {
    await pool.end()
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await main()
}
