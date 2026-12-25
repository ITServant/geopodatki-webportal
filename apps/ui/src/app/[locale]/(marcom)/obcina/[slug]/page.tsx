import { findMunicipalityBySlugOrName } from "@itservant/mod-cadastre"
import { notFound, permanentRedirect } from "next/navigation"

interface PageProps {
  params: Promise<{ slug: string }>
}

function decodeSlug(slug: string): string | null {
  try {
    const decoded = decodeURIComponent(slug).trim()

    return decoded.length > 0 ? decoded : null
  } catch {
    return null
  }
}

export default async function ObcinaRedirectPage({ params }: PageProps) {
  const { slug } = await params
  const decoded = decodeSlug(slug)
  if (!decoded) {
    notFound()
  }

  const muni = findMunicipalityBySlugOrName(decoded)
  if (!muni) {
    notFound()
  }

  // Next.js permanentRedirect() issues HTTP 308 Permanent Redirect.
  permanentRedirect(`/obcine/${muni.slug}`)
}
