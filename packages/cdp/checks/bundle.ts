/** Bundles a program for a browser: it has only the commands it uses, however it imports them, and names no platform. */
import { join } from "node:path"
import { gzipSync } from "node:zlib"

const here = join(import.meta.dirname, "..")
const program = (body: string, ...imports: ReadonlyArray<string>) => `${imports.join("\n")}\n${body}`
const bundle = async (text: string, external: Array<string> = []) => {
  const path = join(here, "checks/bundled.generated.ts")
  await Bun.write(path, text)
  // Of the package's exports, its source: `dist` is there only once it has been built.
  const options = { minify: true, target: "browser", conditions: "bun", external } as const
  const { outputs } = await Bun.build({ entrypoints: [path], ...options }).finally(() => Bun.file(path).delete())
  return (await outputs[0]?.text()) ?? ""
}
const [cdp, own] = ["@effect-browser/cdp", ["effect", "effect/*"]]
const none = await bundle(program("console.log(Cdp.layer)", `import * as Cdp from "${cdp}/Cdp"`), own)
const two = "console.log(Cdp.layer, Page.navigate, Runtime.evaluate)"
const all = {
  "from the whole": program(two, `import { Cdp, Page, Runtime } from "${cdp}"`),
  "from each domain": program(
    two,
    ...["Cdp", "Page", "Runtime"].map((name) => `import * as ${name} from "${cdp}/${name}"`)
  )
}
let problems = 0
for (const [name, text] of Object.entries(all)) {
  const code = await bundle(text, own)
  const methods = [...new Set(code.match(/"[A-Z]\w+\.\w+"/g))].filter((it) => !none.includes(it))
  const [size, more] = [gzipSync(code).length, code.length - none.length]
  const isFine = methods.length === 2 && more < 300 && !code.includes("node:")
  if (!isFine) problems++
  console.log(`${isFine ? "ok  " : "FAIL"} two commands ${name}: ${more} bytes, with ${methods.join(" and ")}`)
  console.log(`     all of this package that comes with them: ${(size / 1000).toFixed(1)} KB compressed`)
}
const whole = gzipSync(await bundle(all["from the whole"])).length
console.log(`     and with Effect: ${(whole / 1000).toFixed(0)} KB compressed`)
if (problems > 0) process.exitCode = 1
