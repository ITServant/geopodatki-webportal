import type { Metadata } from "next"

import { LoginClient } from "./_components/LoginClient"

export const metadata: Metadata = {
  title: "Prijava operaterja | admin.geopodatki.si",
  robots: { index: false, follow: false },
}

export default async function ControlPlaneLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string }>
}) {
  const { reason } = await searchParams
  const isProduction = process.env.NODE_ENV === "production"

  return (
    <LoginClient isProduction={isProduction} initialReason={reason ?? null} />
  )
}
