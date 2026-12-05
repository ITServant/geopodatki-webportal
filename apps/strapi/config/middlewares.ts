export default ({
  env,
}: {
  env: (key: string, defaultValue?: string) => string
}) => {
  const s3Endpoint = env("S3_ENDPOINT", "http://192.168.200.200:9000")
  let s3Host = "192.168.200.200:9000"
  try {
    const parsed = new URL(s3Endpoint)
    s3Host = parsed.host
  } catch {
    // Keep fallback host
  }

  const s3Sources = Array.from(
    new Set([s3Endpoint, s3Host, "192.168.200.200:9000"])
  )

  return [
    "strapi::errors",
    {
      name: "strapi::security",
      config: {
        contentSecurityPolicy: {
          useDefaults: true,
          directives: {
            "connect-src": ["'self'", "https:", ...s3Sources],
            "script-src": [
              "'self'",
              "'unsafe-inline'",
              "'unsafe-eval'",
              "https://maps.googleapis.com",
            ],
            "media-src": [
              "'self'",
              "blob:",
              "data:",
              "https://maps.gstatic.com",
              "https://maps.googleapis.com",
              "*.amazonaws.com",
              "*.blob.core.windows.net",
              ...s3Sources,
            ],
            "img-src": [
              "'self'",
              "blob:",
              "data:",
              "https://maps.gstatic.com",
              "https://maps.googleapis.com",
              "khmdb0.google.com",
              "khmdb0.googleapis.com",
              "khmdb1.google.com",
              "khmdb1.googleapis.com",
              "khm.google.com",
              "khm.googleapis.com",
              "khm0.google.com",
              "khm0.googleapis.com",
              "khm1.google.com",
              "khm1.googleapis.com",
              "khms0.google.com",
              "khms0.googleapis.com",
              "khms1.google.com",
              "khms1.googleapis.com",
              "khms2.google.com",
              "khms2.googleapis.com",
              "khms3.google.com",
              "khms3.googleapis.com",
              "streetviewpixels-pa.googleapis.com",
              "market-assets.strapi.io",
              "*.amazonaws.com",
              "*.blob.core.windows.net",
              ...s3Sources,
            ],
          },
        },
      },
    },
    "strapi::cors",
    "strapi::poweredBy",
    "strapi::logger",
    "strapi::query",
    // Order is important
    // https://github.com/notum-cz/strapi-plugin-smart-populate#add-the-rest-middleware
    "plugin::smart-populate.sanitize-smart-populate",
    "strapi::body",
    "strapi::session",
    "strapi::favicon",
    "strapi::public",
    "strapi::compression",
  ]
}
