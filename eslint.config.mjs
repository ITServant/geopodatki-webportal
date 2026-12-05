import baseConfig from "@repo/eslint-config"
import { packageIsolationConfigs } from "./eslint.domain-order.mjs"

/** @type {import("eslint").Linter.Config[]} */
export default [...baseConfig, ...packageIsolationConfigs]
