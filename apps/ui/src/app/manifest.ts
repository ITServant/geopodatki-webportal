import type { MetadataRoute } from "next"

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Geopodatki.si — Vpogled v zemljišče in legalizacija",
    short_name: "Geopodatki",
    description:
      "Kataster nepremičnin, namenska raba OPN, varstveni režimi in informativno predpreverjanje pred legalizacijo po GZ-1 / GZ-1B.",
    start_url: "/sl",
    scope: "/",
    display: "standalone",
    orientation: "portrait-primary",
    background_color: "#FAFAF9",
    theme_color: "#C8431A",
    lang: "sl",
    dir: "ltr",
    prefer_related_applications: false,
    categories: ["business", "productivity", "utilities"],
    icons: [
      {
        src: "/favicon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/favicon.ico",
        sizes: "32x32",
        type: "image/x-icon",
      },
    ],
    shortcuts: [
      {
        name: "Zemljevid",
        short_name: "Zemljevid",
        url: "/sl",
      },
      {
        name: "Legalizacija",
        short_name: "Legalizacija",
        url: "/sl/legalizacija",
      },
      {
        name: "Moj račun",
        short_name: "Moj račun",
        url: "/sl/racun",
      },
    ],
  }
}
