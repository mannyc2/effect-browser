/**
 * Packs the library as npm gets it, installs that in an empty folder, and there checks types and runs checks under Node. All
 * else in this repository runs the source under Bun. `bun checks/packed.ts [check…]` runs others, such as `acts` or `lost`.
 */
import { $ } from "bun"
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const root = join(import.meta.dirname, "..")
await $`rm -rf dist && bun run --filter ${"./packages/*"} tarball`.cwd(root).quiet()

const versions = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).devDependencies
const needed = ["@effect/platform-node", "@types/bun", "@types/node", "effect"].map((name) => [name, versions[name]])
const packed = readdirSync(join(root, "dist")).map((file) => {
  const [, scope, name] = /^(effect-browser-(?!\d))?(.+?)-\d/.exec(file)!
  return [scope === undefined ? name : `@effect-browser/${name}`, `file:${join(root, "dist", file)}`]
})
const folder = mkdtempSync(join(tmpdir(), "effect-browser-packed-"))
// The host for effect-diagram isn't published yet, so it isn't packed.
const isWritten = (path: string) => !/node_modules|generated|package\.json|\.test\.|diagram\.ts/.test(path)
cpSync(join(root, "checks"), join(folder, "checks"), { recursive: true, filter: isWritten })
for (const used of ["packages/browser/test/model.ts", "packages/cdp/checks/breaks.ts"]) {
  cpSync(join(root, used), join(folder, used))
}
cpSync(join(root, "tsconfig.base.json"), join(folder, "tsconfig.base.json"))
writeFileSync(
  join(folder, "package.json"),
  JSON.stringify({
    private: true,
    type: "module",
    dependencies: Object.fromEntries([...needed, ...packed]),
    // They need each other in versions that npm doesn't have yet.
    overrides: Object.fromEntries(packed)
  })
)
try {
  await $`bun install`.cwd(folder).quiet()
  // What `paths` in tsconfig.json does for Bun.
  const hosted = join(folder, "node_modules/@effect-browser/browserbase")
  mkdirSync(hosted)
  writeFileSync(join(hosted, "package.json"), `{ "type": "module", "main": "index.js" }`)
  writeFileSync(join(hosted, "index.js"), `export * from "../../../checks/browserbase.ts"`)
  const tsc = join(root, "node_modules/.bin/tsc")
  for (const resolution of ["bundler", "nodenext"]) {
    await $`${tsc} -p checks --customConditions null --moduleResolution ${resolution} --module ${
      resolution === "bundler" ? "preserve" : "nodenext"
    }`.cwd(folder)
  }
  const checks = process.argv.length > 2 ? process.argv.slice(2) : ["run"]
  for (const check of checks) await $`node ${`checks/${check}.ts`}`.cwd(folder)
} finally {
  rmSync(folder, { recursive: true, force: true })
}
