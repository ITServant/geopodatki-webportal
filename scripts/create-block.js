#!/usr/bin/env node

/**
 * pnpm generate:block — Scaffolding CLI for page builder blocks.
 *
 * Usage:
 *   node scripts/create-block.js <block-name>
 *
 * Example:
 *   node scripts/create-block.js call-to-action
 *
 * This will create:
 *   - apps/strapi/src/components/sections/<block-name>.JSON
 *   - apps/UI/src/components/page-builder/components/sections/Strapi<BlockName>.tsx
 *   - Auto-register in apps/UI/src/components/page-builder/index.tsx
 */

const {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} = require("node:fs")
const { join } = require("node:path")
const process = require("node:process")

const ROOT = join(__dirname, "..")

function toPascalCase(str) {
  return str
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
    .join("")
}

function toKebabCase(str) {
  return str
    .replaceAll(/([A-Z])/g, "-$1")
    .toLowerCase()
    .replace(/^-/, "")
    .replaceAll(/[^a-z0-9-]+/g, "-")
    .replaceAll(/--+/g, "-")
}

function main() {
  const blockNameArg = process.argv[2]

  if (!blockNameArg) {
    console.error("Usage: node scripts/create-block.js <block-name>")
    console.error('Example: node scripts/create-block.js "call-to-action"')
    process.exit(1)
  }

  const blockName = toKebabCase(blockNameArg)
  const componentName = toPascalCase(blockName)
  const strapiUid = `sections.${blockName}`
  const strapiFileName = `${blockName}.json`
  const reactFileName = `Strapi${componentName}.tsx`

  // Paths
  const strapiDir = join(ROOT, "apps/strapi/src/components/sections")
  const reactDir = join(
    ROOT,
    "apps/ui/src/components/page-builder/components/sections"
  )
  const indexFile = join(ROOT, "apps/ui/src/components/page-builder/index.tsx")

  // Ensure directories exist
  mkdirSync(strapiDir, { recursive: true })
  mkdirSync(reactDir, { recursive: true })

  const strapiPath = join(strapiDir, strapiFileName)
  const reactPath = join(reactDir, reactFileName)

  // Check for conflicts
  if (existsSync(strapiPath) || existsSync(reactPath)) {
    console.error(
      `⚠️  A component with the name "${blockName}" already exists.`
    )
    console.error(`   Strapi schema: ${strapiPath}`)
    console.error(`   React component: ${reactPath}`)
    process.exit(1)
  }

  // ─── Create Strapi schema ───
  const strapiSchema = {
    collectionName: `components_sections_${blockName.replaceAll("-", "_")}s`,
    info: {
      displayName: componentName,
      description: `Auto-generated page builder section: ${componentName}`,
    },
    options: {},
    attributes: {
      title: {
        type: "string",
        required: true,
      },
      description: {
        type: "text",
      },
    },
  }

  writeFileSync(strapiPath, JSON.stringify(strapiSchema, null, 2) + "\n")
  console.log(`✅ Created Strapi schema: ${strapiPath}`)

  // ─── Create React component ───
  const reactComponent = `"use client"

import type { Data } from "@repo/strapi-types"

import type { PageBuilderComponentProps } from "@/types/general"

export function Strapi${componentName}({
  component,
}: PageBuilderComponentProps & {
  component: Data.Component<"${strapiUid}">
}) {
  const { title, description } = component

  return (
    <section className="container mx-auto px-4 py-16 md:py-24">
      <div className="mx-auto max-w-4xl text-center">
        {title && <h2 className="mb-4 text-3xl font-bold md:text-4xl">{title}</h2>}
        {description && (
          <p className="text-muted-foreground mx-auto max-w-2xl text-lg">
            {description}
          </p>
        )}
      </div>
    </section>
  )
}

Strapi${componentName}.displayName = "Strapi${componentName}"

export default Strapi${componentName}
`

  writeFileSync(reactPath, reactComponent)
  console.log(`✅ Created React component: ${reactPath}`)

  // ─── Register in index.tsx ───
  const indexContent = readFileSync(indexFile, "utf-8")

  // Add import
  const importStatement = `import Strapi${componentName} from "@/components/page-builder/components/sections/Strapi${componentName}"`
  const lastExistingImport = indexContent.match(
    /^import .* from "@\/components\/page-builder\/components\/.*"$/gm
  )
  const lastImport = lastExistingImport?.at(-1)

  if (lastImport) {
    const updated = indexContent.replace(
      lastImport,
      `${lastImport}\n${importStatement}`
    )
    writeFileSync(indexFile, updated)
    console.log(`✅ Added import to ${indexFile}`)
  }

  // Add to mapping (before the closing comment)
  const mapEntry = `  "${strapiUid}": Strapi${componentName},`
  const closingComment = "  // Add more components here"
  if (indexContent.includes(closingComment)) {
    const updated = indexContent.replace(
      closingComment,
      `${mapEntry}\n\n  ${closingComment}`
    )
    writeFileSync(indexFile, updated)
    console.log(`✅ Registered "${strapiUid}" in PageContentComponents`)
  }

  console.log(
    `\n🎉 Block "${componentName}" (${strapiUid}) created successfully!`
  )
  console.log("\nNext steps:")
  console.log(`  1. Edit the Strapi schema: ${strapiFileName}`)
  console.log(`  2. Edit the React component: ${reactFileName}`)
  console.log(
    "  3. Register the component in the Page dynamic zone (Strapi admin)"
  )
  console.log("  4. Run \`pnpm generate:types\` to refresh TypeScript types")
}

main()
