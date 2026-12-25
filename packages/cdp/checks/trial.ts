/** Typechecks and runs the eight programs that a newcomer wrote from the README alone: `bun checks/trial.ts FOLDER`. */
import { Cdp, Page, Runtime, Target } from "@effect-browser/cdp"
import { NodeServices } from "@effect/platform-node"
import { $ } from "bun"
import { Cause, Effect, Exit, Option, Queue } from "effect"
import { cpSync, mkdirSync, readdirSync, rmSync } from "node:fs"
import { join } from "node:path"
import { piped } from "./chrome.ts"

const [folder = ""] = process.argv.slice(2)
const here = join(import.meta.dirname, "trial.generated")
rmSync(here, { recursive: true, force: true })
mkdirSync(here)
for (const file of readdirSync(folder)) if (/^t\d.*\.ts$/.test(file)) cpSync(join(folder, file), join(here, file))

const load = (file: string, name: string) =>
  Effect.tryPromise({ try: () => import(join(here, file)), catch: String }).pipe(
    Effect.flatMap((module) => name in module ? Effect.succeed(module[name]) : Effect.fail(`${file} has no ${name}`))
  )
const is = (got: unknown, wanted: unknown) =>
  JSON.stringify(got) === JSON.stringify(wanted)
    ? undefined
    : `got ${JSON.stringify(got)}, wanted ${JSON.stringify(wanted)}`
const evaluate = (expression: string) =>
  Effect.map(Runtime.evaluate({ expression, awaitPromise: true, returnByValue: true }), ({ result }) => result.value)
const visit = Effect.fnUntraced(function*(url: string) {
  const loads = yield* Cdp.subscribe(Page.loadEventFired)
  yield* Page.enable()
  yield* Page.navigate({ url })
  yield* Queue.take(loads)
}, Effect.scoped)

/** Slow answers, a cookie, errors, a script: whatever the programs ask for. */
const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const { pathname } = new URL(request.url)
    const wait = Number(/^\/slow-(\d+)/.exec(pathname)?.[1] ?? 0)
    await Bun.sleep(wait)
    const page = (body: string, more: Record<string, string> = {}) =>
      new Response(`<!doctype html><meta name="viewport" content="width=device-width"><title>Trial</title>${body}`, {
        headers: { "content-type": "text/html", ...more }
      })
    if (pathname === "/cookies") return page("", { "set-cookie": "flavour=oat" })
    if (pathname === "/slow") return page(["40", "400", "200"].map((ms) => `<img src="/slow-${ms}.png">`).join(""))
    if (pathname === "/errors") {
      return page(
        `<script>console.log("fine"); console.error("one", 1); addEventListener("load", () => setTimeout(() => console.error("two"), 150))</script>`
      )
    }
    if (pathname === "/words") return page(`<p>an old hat</p><script src="/script.js"></script>`)
    if (pathname === "/script.js") {
      return new Response(`window.said = "old"`, { headers: { "content-type": "text/javascript" } })
    }
    return pathname.startsWith("/slow-") ? new Response("") : new Response("no old page", { status: 404 })
  }
})
const at = `http://localhost:${server.port}`
const onTab = Effect.provide(Cdp.layerTab)

// What a newcomer exports may need anything, so the checks can't say what they need.
const checks: Record<string, Effect.Effect<string | undefined, unknown, any>> = {
  "t1 cookies": Effect.gen(function*() {
    const cookiesOf = yield* load("t1-cookies.ts", "cookiesOf")
    return is(yield* cookiesOf(`${at}/cookies`), { flavour: "oat" })
  }).pipe(onTab),
  "t2 slowest": Effect.gen(function*() {
    const slowest = yield* load("t2-slowest.ts", "slowest")
    return is(yield* slowest(`${at}/slow`, 2), [`${at}/slow-400.png`, `${at}/slow-200.png`])
  }).pipe(onTab),
  "t3 errors": Effect.gen(function*() {
    const errorsOf = yield* load("t3-errors.ts", "errorsOf")
    return is(yield* errorsOf(`${at}/errors`), ["one 1", "two"])
  }).pipe(onTab),
  "t4 phone": Effect.gen(function*() {
    const asPhone = yield* load("t4-phone.ts", "asPhone")
    const window = evaluate("[innerWidth, devicePixelRatio, navigator.userAgent === 'Test Phone']")
    yield* visit(`${at}/cookies`)
    const before = yield* window
    const inside = yield* asPhone(Effect.andThen(visit(`${at}/cookies`), window))
    yield* Effect.exit(asPhone(Effect.fail("no")))
    yield* visit(`${at}/cookies`)
    return is([inside, yield* window], [[390, 3, true], before])
  }).pipe(onTab),
  "t5 rewrite": Effect.gen(function*() {
    const rewriting = yield* load("t5-rewrite.ts", "rewriting")
    const words = evaluate("document.body.innerText.trim() + ', ' + window.said")
    const inside = yield* rewriting("old", "new")(Effect.andThen(visit(`${at}/words`), words))
    const missing = yield* rewriting("old", "new")(Effect.andThen(visit(`${at}/nothing`), words))
    yield* visit(`${at}/words`)
    return is([inside, missing, yield* words], ["an new hat, old", "no old page, undefined", "an old hat, old"])
  }).pipe(onTab),
  "t6 crashes": Effect.gen(function*() {
    const onCrash = yield* load("t6-crashes.ts", "onCrash")
    const crashed: Array<string> = []
    yield* onCrash((url: string) => Effect.sync(() => crashed.push(url)))
    const open = Effect.fnUntraced(function*(url: string) {
      const { targetId } = yield* Target.createTarget({ url: "about:blank" })
      yield* Cdp.onTarget(targetId, visit(url))
      return targetId
    })
    const closed = yield* open(`${at}/cookies`)
    const crashing = yield* open(`${at}/errors`)
    yield* Target.closeTarget({ targetId: closed })
    yield* Cdp.onTarget(crashing, Effect.ignore(Effect.timeout(Page.navigate({ url: "chrome://crash" }), "3 seconds")))
    yield* Effect.sleep("500 millis")
    // Chrome names the tab by where it went last, and that may be the page that crashes it.
    return is(crashed.length === 1 && [`${at}/errors`, "chrome://crash/"].includes(crashed[0]!), true) &&
      `heard ${JSON.stringify(crashed)}`
  }).pipe(Effect.scoped),
  "t7 source": Effect.gen(function*() {
    const sourceOf = yield* load("t7-source.ts", "sourceOf")
    const there: Option.Option<string> = yield* sourceOf(`${at}/words`, "script.js")
    const missing: Option.Option<string> = yield* sourceOf(`${at}/words`, "other.js")
    return is([Option.getOrUndefined(there), Option.isNone(missing)], [`window.said = "old"`, true])
  }).pipe(onTab),
  "t8 visit": Effect.gen(function*() {
    const visit = yield* load("t8-visit.ts", "visit")
    return is([yield* visit(`${at}/cookies`), yield* visit("http://localhost:1/")], [true, false])
  }).pipe(onTab)
}

const root = join(import.meta.dirname, "../../..")
const typed = await $`bun --bun node_modules/.bin/tsc -p packages/cdp/tsconfig.examples.json --pretty false`.cwd(root)
  .nothrow().text()
for (const file of readdirSync(here).sort()) {
  const problems = typed.split("\n").filter((line) => line.includes(`trial.generated/${file}`))
  console.log(`${problems.length === 0 ? "ok  " : "FAIL"} types of ${file}${problems.map((line) => `\n      ${line}`)}`)
}
for (const [name, check] of Object.entries(checks)) {
  const running = check.pipe(
    Effect.timeout("20 seconds"),
    Effect.provide(piped),
    Effect.provide(NodeServices.layer)
  ) as Effect.Effect<string | undefined, unknown>
  const exit = await Effect.runPromiseExit(running)
  const problem = Exit.isSuccess(exit) ? exit.value : Cause.pretty(exit.cause).split("\n").slice(0, 4).join("\n      ")
  console.log(`${problem === undefined ? "ok  " : "FAIL"} ${name}${problem === undefined ? "" : `\n      ${problem}`}`)
}
const tests = await $`bun --bun node_modules/.bin/vitest run packages/cdp/checks/trial.generated`.cwd(root).nothrow()
  .quiet().text()
console.log(tests.split("\n").filter((line) => /FAIL|Tests|Error/.test(line)).join("\n"))
rmSync(here, { recursive: true, force: true })
server.stop(true)
process.exit()
