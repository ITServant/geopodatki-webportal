import type { Metadata } from "next"

import { LoginClient } from "./_components/LoginClient"

export const metadata: Metadata = {
  title: "Prijava operaterja | admin.geopodatki.si",
  robots: { index: false, follow: false },
}

export default function ControlPlaneLoginPage() {
  return <LoginClient />
}
