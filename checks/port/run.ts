/**
 * Runs the behaviours on one of the libraries:
 *
 *     bun checks/port/run.ts                      # all of them, on this repository's library
 *     bun checks/port/run.ts input frames         # those whose id has one of these words
 *     bun checks/port/run.ts --old input          # on the library before, at PORT_OLD
 *     bun checks/port/run.ts --times 5 --list     # five times each; or only list them
 *     bun checks/port/run.ts --out r.json --go-on # keeps what came out, and leaves out what is in there already
 *
 * `CHROMIUM_PATH` names the Chrome, and `AT_ONCE` or `PORT_CHROMES` how many run at once on this computer, 4 unless given.
 */
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { fileURLToPath } from "node:url"
import { attempt, type Behaviour } from "./harness.ts"
import { withSlots } from "./slots.ts"

const args = process.argv.slice(2)
const flag = (name: string) => {
  const i = args.indexOf(name)
  if (i >= 0) args.splice(i, 1)
  return i >= 0
}
const value = (name: string) => {
  const i = args.indexOf(name)
  return i >= 0 ? args.splice(i, 2)[1] : undefined
}
const isOld = flag("--old")
const isList = flag("--list")
const isQuiet = flag("--quiet")
/** The words are whole ids. */
const isExact = flag("--exact")
const times = Number(value("--times") ?? 1)
const at = Number(value("--at") ?? process.env["AT_ONCE"] ?? process.env["PORT_CHROMES"] ?? 4)
const out = value("--out")
const isGoingOn = flag("--go-on")

// The old library drives Chrome with Playwright, whose transport is made for Node.
if (isOld && "Bun" in globalThis && !isList) {
  const { status } = spawnSync("node", ["--no-warnings", fileURLToPath(import.meta.url), ...process.argv.slice(2)], {
    stdio: "inherit"
  })
  process.exit(status ?? 1)
}

const folder = new URL("./groups/", import.meta.url)
const all: Array<Behaviour> = []
for (const file of readdirSync(folder).filter((name) => name.endsWith(".ts")).sort()) {
  const group: { default: ReadonlyArray<Behaviour> } = await import(new URL(file, folder).href)
  all.push(...group.default)
}
const twice = all.map(({ id }) => id).filter((id, i, ids) => ids.indexOf(id) !== i)
if (twice.length > 0) throw new Error(`Two behaviours are called ${twice.join(", ")}`)
const chosen = all.filter(({ id }) =>
  args.length === 0 || args.some((word) => isExact ? id === word : id.includes(word))
)
if (isList) {
  for (const { features, id, says, why } of chosen) {
    console.log(
      `${why === undefined ? "  " : "- "}${id} [${features.join(" ")}] ${says}${why === undefined ? "" : ` (${why})`}`
    )
  }
  const ported = chosen.filter(({ run }) => run !== undefined).length
  console.log(`${chosen.length} listed, ${ported} ported`)
  process.exit(0)
}

const chrome = process.env["CHROMIUM_PATH"] ?? "/usr/bin/google-chrome"
const { driver } = isOld ? await import("./old.ts") : await import("./new.ts")
const results = new Map<string, Array<{ took: number; wrong: string | undefined }>>(
  isGoingOn && out !== undefined && existsSync(out) ? Object.entries(JSON.parse(readFileSync(out, "utf8"))) : []
)
const keep = () => {
  if (out === undefined) return
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, JSON.stringify(Object.fromEntries(results), undefined, 1))
}
const jobs = chosen.filter(({ id, run }) => run !== undefined && !results.has(id)).flatMap((one) =>
  Array.from({ length: times }, () => one)
)
const work = async () => {
  for (let one = jobs.shift(); one !== undefined; one = jobs.shift()) {
    const { id, says } = one
    const { took, wrong } = await withSlots(one.chromes ?? 1, async () => {
      const began = Date.now()
      const wrong = await attempt(one, driver(chrome), chrome)
      return { took: Date.now() - began, wrong }
    })
    results.set(id, [...results.get(id) ?? [], { took, wrong }])
    keep()
    if (wrong !== undefined || !isQuiet) {
      console.log(
        `${wrong === undefined ? "ok  " : "FAIL"} ${id} (${took} ms)${
          wrong === undefined ? "" : `\n     ${says}\n     ${wrong.replaceAll("\n", "\n     ")}`
        }`
      )
    }
  }
}
await Promise.all(Array.from({ length: at }, work))
const passed = [...results.values()].filter((tries) => tries.every(({ wrong }) => wrong === undefined)).length
console.log(`${passed} of ${results.size} pass on the ${isOld ? "old" : "new"} library`)
keep()
process.exit(passed === results.size ? 0 : 1)
