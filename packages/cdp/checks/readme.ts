/** Typechecks each block of code in the README as a file of its own, as a reader would copy it. */
import { $ } from "bun"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dirname, "..")
const folder = join(root, "checks/readme")
const blocks = [...readFileSync(join(root, "README.md"), "utf8").matchAll(/```ts\n([\s\S]*?)```/g)].map(([, code]) =>
  code ?? ""
)
rmSync(folder, { recursive: true, force: true })
mkdirSync(folder)
blocks.forEach((code, i) => writeFileSync(join(folder, `block${i + 1}.ts`), code))
const said = await $`bun --bun tsc -p tsconfig.examples.json --pretty false`.cwd(root).nothrow().text()
const problems = said.split("\n").filter((line) => line.startsWith("checks/readme/"))
for (const problem of problems) console.log(problem)
console.log(`${blocks.length} blocks, ${problems.length} problems`)
rmSync(folder, { recursive: true })
if (problems.length > 0) process.exitCode = 1
