// @effect-diagnostics missingReturnYieldStar:off
/**
 * A program over one of the libraries in a process of its own, as a user has it, to see what it leaves behind. It says `READY`
 * once it has a page, and then does what its first word says.
 *
 *     bun checks/port/program.ts new|old CHROME stay|end|fail|give-up|lost|signals|stuck [address]
 */
import { existsSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const [library, chrome = "", what = "end", address = "about:blank"] = process.argv.slice(2)
const signals = () => ["SIGINT", "SIGTERM", "SIGHUP"].map((name) => process.listenerCount(name)).join()
const before = signals()
const ready = () => {
  console.log(`SIGNALS ${before === signals()}`)
  console.log("READY")
}

const old = async () => {
  const root = process.env["PORT_OLD"] ?? fileURLToPath(new URL("../../../port-old", import.meta.url))
  const load = (path: string): Promise<any> => import(pathToFileURL(join(root, path)).href)
  const { Effect, Fiber } = await load("node_modules/effect/dist/index.js")
  const Chromium = await load("packages/chromium/dist/Chromium.mjs")
  const program = Effect.scoped(Effect.gen(function*() {
    const browser = yield* Chromium.make({ executablePath: chrome })
    const page = yield* browser.firstPage
    yield* page.goto(address)
    ready()
    if (what === "fail") return yield* Effect.fail("it failed")
    if (what === "end" || what === "signals" || what === "stuck") return
    if (what === "lost") {
      yield* browser.disconnected
      return console.log("LOST")
    }
    yield* Effect.never
  }))
  const fiber = Effect.runFork(what === "give-up" ? Effect.timeout(program, Number(address)) : program)
  // What a runner for Node does, which the old library had from Effect's platform package.
  if (what !== "signals") {
    for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => Effect.runFork(Fiber.interrupt(fiber)))
  }
  const exit = await Effect.runPromise(Fiber.await(fiber))
  console.log(`ENDED ${exit._tag}`)
  process.exitCode = exit._tag === "Success" ? 0 : 1
}

const now = async () => {
  const { NodeRuntime, NodeServices } = await import("@effect/platform-node")
  const Effect = await import("effect/Effect")
  const Layer = await import("effect/Layer")
  const ChildProcess = await import("effect/process/ChildProcess")
  const { Browser, Page } = await import("effect-browser")
  const { Chromium } = await import("@effect-browser/chromium")
  process.env["CHROMIUM_PATH"] = chrome
  const started = /google-chrome/.test(chrome) || !existsSync(chrome)
    ? Chromium.layer
    : Layer.unwrap(
      Effect.map(Chromium.headless, (command) =>
        Chromium.layerCommand(
          command._tag === "StandardCommand"
            ? ChildProcess.make(command.command, [...command.args, "--no-sandbox"])
            : command
        ))
    )
  const program = Effect.gen(function*() {
    if (what !== "give-up") yield* Page.goto(address)
    ready()
    if (what === "fail") return yield* Effect.fail("it failed")
    if (what === "end" || what === "signals" || what === "stuck") return
    if (what === "lost") {
      yield* Browser.lost
      return console.log("LOST")
    }
    yield* Effect.never
  }).pipe(Effect.provide(started), Effect.provide(NodeServices.layer))
  const bounded = what === "give-up" ? Effect.timeout(program, Number(address)) : program
  const told = Effect.onExit(bounded, (exit) => Effect.sync(() => console.log(`ENDED ${exit._tag}`)))
  if (what === "signals") return void await Effect.runPromise(told)
  NodeRuntime.runMain(told, { disableErrorReporting: true })
}

await (library === "old" ? old() : now())
