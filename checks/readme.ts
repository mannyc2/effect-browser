/** Typechecks the code of the README as one module, as a caller would have written it. */
import { $ } from "bun"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dirname, "..")
const blocks = Array.from(
  readFileSync(join(root, "README.md"), "utf8").matchAll(/```ts\n([\s\S]*?)```/g),
  ([, code]) => code!
)
const lines = blocks.join("\n").split("\n")
const isImport = (line: string) => line.startsWith("import ")
// What a block only shows is there for the reader, and so isn't unused.
const shown = lines.filter((line) => !isImport(line)).map((line) => line.replace(/^const /, "export const "))
const module = [...lines.filter(isImport), ...shown, ""].join("\n")
writeFileSync(join(root, "checks/programs/readme.generated.ts"), module)

const said = await $`bun --bun node_modules/.bin/tsc -p checks --pretty false`.cwd(root).nothrow().text()
const problems = said.split("\n").filter((line) => line.startsWith("checks/programs/readme.generated.ts"))
for (const problem of problems) console.log(problem)
console.log(`${blocks.length} blocks, ${problems.length} problems`)
process.exit(problems.length === 0 ? 0 : 1)
