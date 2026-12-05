import { defineConfig } from "tsup"

export default defineConfig([
  {
    entry: {
      index: "src/index.ts",
      navigation: "src/navigation.ts",
    },
    format: ["esm"],
    dts: true,
    clean: true,
    splitting: false,
    external: [
      "react",
      "react-dom",
      "lucide-react",
      "@radix-ui/react-dialog",
      "@radix-ui/react-dropdown-menu",
      "@itservant/core",
    ],
  },
  {
    entry: {
      "shell/index": "src/shell/index.ts",
    },
    format: ["esm"],
    dts: true,
    clean: false,
    splitting: false,
    banner: {
      js: '"use client";',
    },
    external: [
      "react",
      "react-dom",
      "lucide-react",
      "@radix-ui/react-dialog",
      "@radix-ui/react-dropdown-menu",
      "@itservant/core",
    ],
  },
])
