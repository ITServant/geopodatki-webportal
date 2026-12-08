import type { MetadataRoute } from "next"

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "geopodatki Nadzorna plošča",
    short_name: "geopodatki Admin",
    description:
      "Operativna nadzorna plošča za naročila, SEPA usklajevanje, najemnike in telemetrijo.",
    start_url: "/",
    display: "standalone",
    background_color: "#F7F5F0",
    theme_color: "#B4532A",
    lang: "sl",
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
      },
    ],
  }
}
