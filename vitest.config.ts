import { fileURLToPath } from "node:url"
import { defineConfig } from "vitest/config"

const source = (path: string) => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig({
  resolve: {
    // The tests use the packages by the names their users do.
    alias: [
      { find: /^effect-browser$/, replacement: source("./packages/browser/src/index.ts") },
      { find: /^effect-browser\/(.*)$/, replacement: source("./packages/browser/src/$1.ts") },
      { find: /^@effect-browser\/human-strokes$/, replacement: source("./packages/human-strokes/src/index.ts") },
      { find: /^@effect-browser\/diagram$/, replacement: source("./packages/diagram/src/index.ts") },
      { find: /^@effect-browser\/cdp$/, replacement: source("./packages/cdp/src/index.ts") },
      { find: /^@effect-browser\/cdp\/(Cdp|TestCdp)$/, replacement: source("./packages/cdp/src/$1.ts") },
      { find: /^@effect-browser\/cdp\/(.*)$/, replacement: source("./packages/cdp/src/domains/$1.ts") }
    ]
  },
  test: {
    include: [
      "packages/*/{examples,test}/**/*.test.ts",
      "checks/programs/*.test.ts",
      "checks/trial.generated/*.test.ts",
      "packages/cdp/checks/trial.generated/*.test.ts",
      "release/test/*.test.ts"
    ]
  }
})
