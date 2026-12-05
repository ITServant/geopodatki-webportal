import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"
import { use } from "react"

import { RegisterForm } from "./_components/RegisterForm"

export default function RegisterPage({
  params,
}: PageProps<"/[locale]/auth/register">) {
  const { locale } = use(params) as { locale: Locale }

  setRequestLocale(locale)

  return <RegisterForm />
}
