/**
 * Packs the library as npm gets it, installs that in an empty folder, and there checks types and runs checks under Node, a
 * few of them bundled into one file. All else in this repository runs the source under Bun. `bun checks/packed.ts [check…]`
 * runs others, such as `acts` or `lost`.
 */
import { $ } from "bun"
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const root = join(import.meta.dirname, "..")
await $`rm -rf dist && bun run --filter ${"./packages/*"} tarball`.cwd(root).quiet()

const versions = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).devDependencies
const names = ["@effect/platform-node", "@types/bun", "@types/node", "effect", "esbuild"]
const needed = names.map((name) => [name, versions[name]])
const packed = readdirSync(join(root, "dist")).map((file) => {
  const [, scope, name] = /^(effect-browser-(?!\d))?(.+?)-\d/.exec(file)!
  return [scope === undefined ? name : `@effect-browser/${name}`, `file:${join(root, "dist", file)}`]
})
const folder = mkdtempSync(join(tmpdir(), "effect-browser-packed-"))
const isWritten = (path: string) => !/node_modules|generated|package\.json|\.test\./.test(path)
cpSync(join(root, "checks"), join(folder, "checks"), { recursive: true, filter: isWritten })
const used = ["packages/browser/test/alike.ts", "packages/browser/test/model.ts", "packages/cdp/checks/breaks.ts"]
for (const path of used) {
  cpSync(join(root, path), join(folder, path))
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
  const session = readFileSync(join(folder, "node_modules/@effect-browser/cdp/dist/internal/session.d.ts"), "utf8")
  if (!session.includes("ended") || session.includes("keepOn")) throw new Error("A session shows how Cdp is made.")
  const tsc = join(root, "node_modules/.bin/tsc")
  for (const resolution of ["bundler", "nodenext"]) {
    await $`${tsc} -p checks --customConditions null --moduleResolution ${resolution} --module ${
      resolution === "bundler" ? "preserve" : "nodenext"
    }`.cwd(folder)
  }
  const checks = process.argv.length > 2 ? process.argv.slice(2) : ["run"]
  for (const check of checks) await $`node ${`checks/${check}.ts`}`.cwd(folder)
  // Only tests need this one, so whoever bundles a program may not have it.
  rmSync(join(folder, "node_modules/happy-dom"), { recursive: true, force: true })
  // In one file, as a server gets it. Its names are short, but its functions keep theirs, which a page knows nothing of.
  const needs = `--banner:js=import{createRequire}from"node:module";const require=createRequire(import.meta.url);`
  const how = ["--minify", "--keep-names", "--platform=node", "--format=esm", needs]
  await $`node_modules/.bin/esbuild checks/acts.ts --bundle --outfile=bundled.mjs ${how}`.cwd(folder)
  await $`node bundled.mjs ${["keys held", "keys write", "Enter sends"]}`.cwd(folder)
} finally {
  rmSync(folder, { recursive: true, force: true })
}
