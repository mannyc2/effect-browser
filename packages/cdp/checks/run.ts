/** Runs the examples, and what only a real Chrome can show, in a Chrome for each: `bun checks/run.ts [part of a name]`. */
import { Browser, Cdp, Fetch, Input, Page, Runtime, Target, TestCdp, Tracing } from "@effect-browser/cdp"
import { NodeServices } from "@effect/platform-node"
import { Cause, Duration, Effect, Exit, FileSystem, Layer, Queue } from "effect"
import { withAnother } from "../examples/again.ts"
import { coverage, trace } from "../examples/coverage.ts"
import { har } from "../examples/har.ts"
import { heapSnapshot } from "../examples/heap.ts"
import { intercept } from "../examples/intercept.ts"
import { pdf } from "../examples/pdf.ts"
import { screencast } from "../examples/screencast.ts"
import { followTabs } from "../examples/tabs.ts"
import { title } from "../examples/title.ts"
import { listening, piped } from "./chrome.ts"
import { breakpointed } from "./node.ts"
import { Web, web } from "./web.ts"

const is = (got: unknown, wanted: unknown) =>
  JSON.stringify(got) === JSON.stringify(wanted)
    ? undefined
    : `got ${JSON.stringify(got)}, wanted ${JSON.stringify(wanted)}`
const evaluate = (expression: string) =>
  Effect.map(Runtime.evaluate({ expression, awaitPromise: true, returnByValue: true }), ({ result }) => result.value)
/** Until the page says so in its title. */
const done = evaluate(
  `new Promise((done) => { const look = () => document.title === "Done" ? done() : setTimeout(look, 10); look() })`
)
const temporary = Effect.flatMap(FileSystem.FileSystem, (fs) => fs.makeTempFileScoped())
const onTab = Effect.provide(Cdp.layerTab)

const all = [
  "frame",
  "inner worker",
  "popup",
  "popup without an opener",
  "service worker",
  "shared worker",
  "tab",
  "worker",
  "worker of the frame"
]
/** Opens a page with a target of each kind, and gives what so many of them said in their first line, or after ten seconds. */
const kinds = Effect.fnUntraced(function*(many: number) {
  const { asked, here } = yield* Web
  const said = () =>
    asked.filter((url) => url.startsWith("/early/")).map((url) => decodeURI(url).slice(7, -5).replace("/", " ")).sort()
  const { targetId } = yield* Target.createTarget({ url: "about:blank" })
  const click = { x: 5, y: 5, button: "left", clickCount: 1 } as const
  yield* Cdp.onTarget(
    targetId,
    Effect.gen(function*() {
      const loads = yield* Cdp.subscribe(Page.loadEventFired)
      yield* Page.enable()
      yield* Page.navigate({ url: `${here}/kinds` })
      yield* Queue.take(loads)
      for (const type of ["mousePressed", "mouseReleased", "mousePressed", "mouseReleased"] as const) {
        yield* Input.dispatchMouseEvent({ ...click, type }) // a popup for each click
      }
      for (let times = 0; times < 200 && said().length < many; times++) yield* Effect.sleep("50 millis")
    }).pipe(Effect.scoped)
  )
  return said()
})

const checks: Record<string, Effect.Effect<string | undefined, unknown, Cdp.Session | Web | FileSystem.FileSystem>> = {
  "the title": Effect.gen(function*() {
    return is(yield* title((yield* Web).here), "Home")
  }).pipe(onTab),
  "every request, with frames and workers": Effect.gen(function*() {
    const { asked, here } = yield* Web
    const entries = yield* har(
      Page.navigate({ url: `${here}/deep` }).pipe(Effect.andThen(done), Effect.andThen(Effect.sleep("300 millis")))
    )
    const path = (url: string) => new URL(url).pathname
    return is(entries.map(({ url }) => path(url)).filter((it) => it !== "/favicon.ico").sort(), [...asked].sort())
      ?? is(entries.filter(({ bytes, status = 0 }) => status < 200 || status > 299 || bytes === undefined), [])
  }).pipe(onTab),
  "blocking and answering": Effect.gen(function*() {
    const { asked, here } = yield* Web
    yield* intercept(/app\.js/, { "/made-up": `{"a":1}` })
    yield* title(here)
    return is(yield* evaluate(`fetch("/made-up").then((it) => it.json())`), { a: 1 }) ?? is(asked, ["/"])
  }).pipe(onTab, Effect.scoped),
  "pictures at the pace of a slow reader": Effect.gen(function*() {
    const pictures = yield* Queue.unbounded<number>()
    yield* screencast((jpeg) => Effect.andThen(Effect.sleep("100 millis"), Queue.offer(pictures, jpeg.length)))
    yield* evaluate(
      `setInterval(() => { document.body.style.background = "#" + Math.floor(Math.random() * 0xffffff).toString(16) }, 5)`
    )
    yield* Effect.sleep("1 second")
    const { length } = yield* Queue.takeAll(pictures)
    return length >= 3 && length <= 11 ? undefined : `${length} pictures`
  }).pipe(onTab, Effect.scoped),
  "a PDF into a file": Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* temporary
    yield* title((yield* Web).here)
    yield* pdf(path)
    return is((yield* fs.readFileString(path)).slice(0, 5), "%PDF-")
  }).pipe(onTab, Effect.scoped),
  "a heap snapshot": Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* temporary
    yield* heapSnapshot(path)
    return is(Object.keys(JSON.parse(yield* fs.readFileString(path))).slice(0, 2), ["snapshot", "nodes"])
  }).pipe(onTab, Effect.scoped),
  "coverage": Effect.gen(function*() {
    const { here } = yield* Web
    const used = yield* coverage(title(here))
    const share = used.get(`${here}/app.js`) ?? 0
    return share > 0.3 && share < 0.7 ? undefined : `${share} of app.js`
  }).pipe(onTab),
  "a trace": Effect.gen(function*() {
    // One that nobody ends does so by itself. Chrome makes no second at the same time.
    const ends = yield* Cdp.subscribe(Tracing.tracingComplete)
    yield* Effect.scoped(Tracing.start())
    yield* Queue.take(ends)
    const fs = yield* FileSystem.FileSystem
    const path = yield* temporary
    const tab = yield* Cdp.attach((yield* Target.createTarget({ url: "about:blank" })).targetId)
    yield* trace(path, Effect.provideService(title((yield* Web).here), Cdp.Session, tab))
    return JSON.parse(yield* fs.readFileString(path)).traceEvents.length > 10 ? undefined : "an empty trace"
  }).pipe(Effect.scoped),
  "every kind of target is set up before its first line": Effect.gen(function*() {
    const isEarly = "globalThis.isEarly = true"
    yield* Cdp.forEachTarget(({ type }) =>
      type === "page" || type === "iframe"
        ? Effect.andThen(Page.enable(), Cdp.tell(Page.addScriptToEvaluateOnNewDocument({ source: isEarly })))
        : evaluate(isEarly)
    )
    return is(yield* kinds(9), all.map((who) => `${who} true`).sort())
  }).pipe(Effect.scoped),
  "those that aren't wanted go on": Effect.gen(function*() {
    const types: Array<string> = []
    yield* Cdp.forEachTarget(({ type }) => Effect.sync(() => types.push(type)), { types: ["page"] })
    return is((yield* kinds(9)).length, 9) ?? is([...new Set(types)], ["page"])
  }).pipe(Effect.scoped),
  "every tab, through a crash": Effect.gen(function*() {
    const { here } = yield* Web
    const said = yield* Queue.unbounded<string>()
    yield* followTabs((what) => Queue.offer(said, what))
    const { targetId } = yield* Target.createTarget({ url: "about:blank" })
    // It answers once it is set up. On its way before that, Chrome may leave out what it was asked to tell.
    yield* Cdp.onTarget(targetId, Effect.andThen(evaluate("0"), Page.navigate({ url: here })))
    const heard: Array<string> = []
    const until = Effect.fnUntraced(function*(length: number) {
      while (heard.length < length) {
        const what = yield* Queue.take(said)
        if (what.startsWith(targetId) && !what.endsWith("about:blank")) {
          heard.push(what.slice(targetId.length + 1).replace(here, ""))
        }
      }
    })
    yield* until(2)
    yield* Cdp.onTarget(targetId, Cdp.tell(Page.crash()))
    yield* until(5)
    yield* Target.closeTarget({ targetId })
    yield* until(6)
    return is(heard, ["is here", "went to /", "crashed", "is here", "went to /", "closed"])
  }).pipe(Effect.scoped),
  "a crashed tab whose requests somebody held is loaded again": Effect.gen(function*() {
    const { here } = yield* Web
    const { targetId } = yield* Target.createTarget({ url: "about:blank" })
    const held = yield* Cdp.attach(targetId)
    yield* Effect.gen(function*() {
      yield* evaluate("0")
      yield* Cdp.answer(Fetch.requestPaused, () => Effect.void)
      yield* Fetch.enable()
      yield* Page.navigate({ url: here })
    }).pipe(Effect.provideService(Cdp.Session, held))
    yield* Cdp.onTarget(targetId, Cdp.tell(Page.crash()))
    const { because } = yield* Effect.flip(held.ended)
    // On another session, while the first one still has them on.
    const again = Effect.andThen(
      Page.navigate({ url: here }),
      evaluate(
        `new Promise((done) => {
          const tell = () => done(document.title)
          if (document.readyState === "complete") tell()
          else addEventListener("load", tell)
        })`
      )
    )
    return is([because, yield* Cdp.onTarget(targetId, again)], ["crashed", "Home"])
  }).pipe(Effect.scoped),
  "a dialog is for whoever answers it, not for all who look on": Effect.gen(function*() {
    yield* Cdp.forEachTarget(() => Page.enable(), { types: ["page"] })
    return yield* Effect.gen(function*() {
      yield* Page.enable()
      yield* Cdp.answer(
        Page.javascriptDialogOpening,
        () => Effect.delay(Page.handleJavaScriptDialog({ accept: true }), "100 millis")
      )
      return is([yield* evaluate(`confirm("?")`), yield* evaluate(`confirm("!")`)], [true, true])
    }).pipe(Effect.scoped, onTab)
  }).pipe(Effect.scoped),
  "a new browser after a loss": Effect.gen(function*() {
    const { here } = yield* Web
    let times = 0
    const program = Effect.gen(function*() {
      if (++times === 1) yield* Browser.crash()
      return yield* title(here)
    })
    return is([yield* withAnother(program, Layer.provide(Cdp.layerTab, piped)), times], ["Home", 2])
  }),
  "a breakpoint in Node": breakpointed
}

const folder = process.env["RECORD"]
const chosen = process.argv.slice(2)
const wanted = Object.entries(checks).filter(([name]) =>
  chosen.length === 0 || chosen.some((part) => name.includes(part))
)
const results = await Effect.runPromise(
  Effect.forEach(wanted, ([name, check], index) =>
    check.pipe(
      Effect.provide(index % 2 === 0 ? piped : listening),
      // `RECORD=folder` keeps what went over each connection.
      Effect.provide(folder === undefined ? Layer.empty : TestCdp.layerRecorder(`${folder}/${index}.txt`)),
      Effect.provide(web),
      Effect.provide(NodeServices.layer),
      Effect.timeout("30 seconds"),
      Effect.exit,
      Effect.timed,
      Effect.map(([took, exit]) => {
        const problem = Exit.isSuccess(exit)
          ? exit.value
          : Cause.pretty(exit.cause).split("\n").slice(0, 8).join("\n      ")
        console.log(
          `${problem === undefined ? "ok  " : "FAIL"} ${name} (${Duration.format(took)})${
            problem === undefined ? "" : `\n      ${problem}`
          }`
        )
        return problem === undefined
      })
    ), { concurrency: 3 })
)
console.log(`${results.filter(Boolean).length} of ${results.length}`)
process.exit(results.includes(false) ? 1 : 0)
