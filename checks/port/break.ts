/**
 * Shows that the behaviours' tests can fail: switches features of the old library off in a copy of it, one at a time, and
 * runs on that copy the behaviours that should notice.
 *
 *     bun checks/port/break.ts            # every group's breaks
 *     bun checks/port/break.ts input      # those of `breaks/input.ts`
 *     bun checks/port/break.ts input caret   # of these, the ones whose name has this word
 */
import { spawn } from "node:child_process"
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

/** One feature switched off. */
export interface Break {
  readonly name: string
  /** What to replace, in files under the old repository's `packages`. Each `from` is there exactly once. */
  readonly edits: ReadonlyArray<{ readonly file: string; readonly from: string; readonly to: string }>
  /** The behaviours that should fail then, by their whole id. */
  readonly fails: ReadonlyArray<string>
}

const here = fileURLToPath(new URL(".", import.meta.url))
const old = process.env["PORT_OLD"] ?? resolve(here, "../../../port-old")
const [chosen, word] = process.argv.slice(2)

const execute = (command: string, args: ReadonlyArray<string>, cwd: string, env: Record<string, string> = {}) =>
  new Promise<{ code: number; said: string }>((done) => {
    const child = spawn(command, args, { cwd, env: { ...process.env, ...env } })
    let said = ""
    child.stdout.on("data", (chunk) => said += chunk)
    child.stderr.on("data", (chunk) => said += chunk)
    child.on("exit", (code) => done({ code: code ?? 1, said }))
  })

const attempt = async ({ edits, fails, name }: Break): Promise<ReadonlyArray<string>> => {
  const copy = mkdtempSync(join(tmpdir(), "port-broken-"))
  try {
    symlinkSync(join(old, "node_modules"), join(copy, "node_modules"))
    for (const one of ["vite.config.ts", "package.json", "tsconfig.base.json"]) cpSync(join(old, one), join(copy, one))
    mkdirSync(join(copy, "packages"))
    for (const one of ["browser", "chromium"]) {
      cpSync(join(old, "packages", one), join(copy, "packages", one), {
        recursive: true,
        verbatimSymlinks: true,
        filter: (path) => !/\/packages\/\w+\/(test|examples|\.work)(\/|$)/.test(path)
      })
    }
    for (const { file, from, to } of edits) {
      const path = join(copy, "packages", file)
      const code = readFileSync(path, "utf8")
      if (code.split(from).length !== 2) {
        throw new Error(`${name}: "${from}" is ${code.split(from).length - 1} times in ${file}`)
      }
      writeFileSync(path, code.replace(from, () => to))
    }
    for (const one of new Set(edits.map(({ file }) => file.split("/")[0]!))) {
      const cwd = join(copy, "packages", one)
      const { code, said } = await execute("./node_modules/.bin/vp", ["pack", "--no-dts", "--no-sourcemap"], cwd)
      if (code !== 0) throw new Error(`${name} doesn't build:\n${said.slice(-1500)}`)
    }
    const out = join(copy, "results.json")
    const { said } = await execute(
      "node",
      ["--no-warnings", join(here, "run.ts"), "--old", "--quiet", "--exact", "--out", out, ...fails],
      here,
      { PORT_OLD: copy }
    )
    let results: Record<string, ReadonlyArray<{ wrong?: string }>>
    try {
      results = JSON.parse(readFileSync(out, "utf8"))
    } catch {
      throw new Error(`${name}: nothing ran:\n${said.slice(-1500)}`)
    }
    const failed = fails.filter((id) => results[id]?.some(({ wrong }) => wrong !== undefined))
    const passed = fails.filter((id) => !failed.includes(id))
    console.log(
      `${passed.length === 0 ? "ok  " : "MISS"} ${name}${
        passed.length === 0 ? "" : `: these still pass: ${passed.join(", ")}`
      }`
    )
    for (const id of failed) {
      console.log(
        `       ${id}: ${results[id]!.find(({ wrong }) => wrong !== undefined)!.wrong!.split("\n")[0]!.slice(0, 160)}`
      )
    }
    return failed
  } finally {
    rmSync(copy, { recursive: true, force: true })
  }
}

const caught = new Set<string>()
const groups = readdirSync(join(here, "breaks")).filter((file) => file.endsWith(".ts"))
  .filter((file) => chosen === undefined || file === `${chosen}.ts`)
const jobs: Array<Break> = []
for (const file of groups) {
  const { default: breaks }: { default: ReadonlyArray<Break> } = await import(join(here, "breaks", file))
  jobs.push(...breaks.filter(({ name }) => word === undefined || name.includes(word)))
}
let isBad = false
await Promise.all(Array.from({ length: Number(process.env["AT_ONCE"] ?? 3) }, async () => {
  for (let one = jobs.shift(); one !== undefined; one = jobs.shift()) {
    try {
      const failed = await attempt(one)
      if (failed.length < one.fails.length) isBad = true
      for (const id of failed) caught.add(id)
    } catch (error) {
      isBad = true
      console.log(`FAIL ${error instanceof Error ? error.message : error}`)
    }
  }
}))
if (word === undefined) {
  for (const file of groups) {
    const { default: behaviours } = await import(join(here, "groups", file))
    const never = behaviours.filter((one: any) => one.run !== undefined && !caught.has(one.id)).map((one: any) =>
      one.id
    )
    if (never.length > 0) {
      isBad = true
      console.log(`Never seen to fail in ${file}: ${never.join(", ")}`)
    }
  }
}
process.exit(isBad ? 1 : 0)
