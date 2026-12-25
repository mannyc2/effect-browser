/** Browsers and tabs that end, are shared, are replaced, or run already. */
import { Chromium } from "@effect-browser/chromium"
import { NodeServices } from "@effect/platform-node"
import { Clock, Deferred, Effect, Exit, Fiber, FileSystem, Layer, Logger, Option, Random, Schema, Stream } from "effect"
import { Browser, Locator, Page } from "effect-browser"
import { FetchHttpClient } from "effect/http"
import { ChildProcess } from "effect/process"
import { tmpdir } from "node:os"
import { another as local, html, is, pages, runAll } from "./harness.ts"
import { run as keepGoing } from "./programs/11-keep-going.ts"
import { tenTabs } from "./programs/swaps.ts"
import { station } from "./programs/t9-station.ts"
import { heldBack, opened, senders, share } from "./servers.ts"
import { web } from "./web.ts"

const Any = Schema.Any
const soon = (holds: () => boolean) =>
  Effect.sleep("50 millis").pipe(Effect.repeat({ until: () => holds() }), Effect.timeoutOption("40 seconds"))
const crash = Browser.send("Browser.crash").pipe(Effect.ignore)
/** The usual Chromium, with one more flag. */
const flagged = (flag: string) =>
  Chromium.headless.pipe(
    Effect.map(({ args, command }) => Chromium.layerCommand(ChildProcess.make(command, [...args, flag]))),
    Layer.unwrap
  )
const attached = Effect.gen(function*() {
  const port = yield* Random.nextIntBetween(20_000, 50_000)
  const own = Browser.layerUrl(`http://127.0.0.1:${port}`).pipe(Layer.provide(FetchHttpClient.layer))
  return { layer: flagged(`--remote-debugging-port=${port}`), own }
})

await runAll({
  "a killed browser says so": Effect.gen(function*() {
    yield* Page.goto("https://news.example")
    const act = yield* Effect.forkChild(Effect.flip(Page.waitFor(Locator.text("never there"))), {
      startImmediately: true
    })
    yield* crash
    const lost = yield* Browser.lost.pipe(Effect.timeout("30 seconds"))
    const waiting = yield* Fiber.join(act)
    const later = yield* Effect.flip(Page.click(Locator.text("Home")))
    const [took] = yield* Effect.timed(Effect.exit(Page.title))
    return is([lost._tag, waiting.reason._tag, later.reason._tag, Number.parseInt(String(took)) < 1e8], [
      "BrowserLost",
      "BrowserLost",
      "BrowserLost",
      true
    ])
  }),
  "a page asked for when the browser goes": Effect.gen(function*() {
    const asked = yield* Deferred.make<void>()
    const going = yield* Page.goto("https://pay.example/once").pipe(
      Browser.onRequest("https://pay.example/once", Effect.andThen(Deferred.succeed(asked, undefined), Effect.never)),
      Effect.flip,
      Effect.forkChild({ startImmediately: true })
    )
    yield* Deferred.await(asked)
    yield* crash
    const { reachedPage, reason } = yield* Fiber.join(going)
    return is([reason._tag, reachedPage], ["BrowserLost", true])
  }),
  "a tab that goes isn't still": Effect.gen(function*() {
    const other = yield* Layer.build(Page.layer)
    return yield* Effect.gen(function*() {
      yield* Page.goto("https://moves.example/")
      const waiting = yield* Effect.forkChild(Effect.flip(Page.still), { startImmediately: true })
      yield* Effect.sleep("300 millis")
      yield* Page.close
      const { reason } = yield* Fiber.join(waiting).pipe(Effect.timeout("20 seconds"))
      return is(reason._tag === "PageGone" ? reason.because : reason._tag, "closed")
    }).pipe(Effect.provideContext(other))
  }).pipe(
    Effect.scoped,
    pages({
      "moves.example/": html(
        "Moves",
        `<p id="p">0</p><script>const move = () => { p.textContent++; requestAnimationFrame(move) }; move()</script>`
      )
    })
  ),
  "until it is lost": Effect.gen(function*() {
    const result = yield* Browser.untilLost(Effect.andThen(crash, Page.click(Locator.text("Home"))))
    const fine = yield* Browser.untilLost(Effect.succeed(3)).pipe(Effect.provide(local))
    const failed = yield* Browser.untilLost(Effect.fail("mine")).pipe(Effect.flip, Effect.provide(local))
    return is([(result as { _tag?: string })?._tag, fine, failed], ["BrowserLost", 3, "mine"])
  }),
  "a crashed tab": Effect.gen(function*() {
    yield* Page.goto("https://news.example")
    yield* Page.layer.pipe(
      Layer.build,
      Effect.flatMap((other) =>
        Effect.gen(function*() {
          const waiting = yield* Effect.forkChild(Effect.flip(Page.waitFor(Locator.text("never there"))), {
            startImmediately: true
          })
          yield* Page.goto("https://shop.example/terms") // as tabs of one site may share a process
          yield* Effect.ignore(Page.send("Page.crash")).pipe(Effect.timeoutOption("2 seconds"))
          const error = yield* Fiber.join(waiting).pipe(Effect.timeout("30 seconds"))
          const later = yield* Effect.flip(Page.title)
          return [error.reason, later.reason]
        }).pipe(Effect.provideContext(other))
      )
    ).pipe(
      Effect.scoped,
      Effect.map((reasons) => reasons.map((reason) => reason._tag === "PageGone" ? reason.because : reason._tag)),
      Effect.flatMap((reasons) => reasons.join() === "crashed,crashed" ? Effect.void : Effect.fail(`saw ${reasons}`))
    )
    return is(yield* Page.title, "News")
  }),
  "two parts share, and go on in the next": Effect.gen(function*() {
    let opened = 0
    const lives: Array<string> = []
    const browsers = yield* Browser.keep(Layer.tap(local, () =>
      Effect.sync(() => {
        opened++
      })))
    const part = (name: string, body: Effect.Effect<unknown, unknown, Browser.Browser | Page.Page>) =>
      Effect.andThen(Effect.sync(() => lives.push(name)), body).pipe(
        Browser.untilLost,
        Effect.provide(browsers.get),
        Effect.forever,
        Effect.forkScoped
      )
    yield* part("watch", Effect.andThen(Page.screencast.pipe(Stream.runDrain), Effect.never))
    yield* part(
      "act",
      Effect.gen(function*() {
        yield* Page.goto("https://news.example")
        yield* Page.click(Locator.text("World")).pipe(Effect.andThen(Effect.sleep("200 millis")))
        yield* crash
        return yield* Effect.never
      }).pipe(web)
    )
    yield* soon(() => lives.length >= 6)
    const [watch, act] = ["watch", "act"].map((name) => lives.filter((life) => life === name).length)
    return watch! >= 3 && act! >= 3 && Math.abs(watch! - act!) <= 1 && opened === Math.max(watch!, act!)
      ? undefined
      : `watch ${watch}, act ${act}, opened ${opened}`
  }).pipe(Effect.scoped),
  "the station": Effect.gen(function*() {
    const lives: Array<string> = []
    yield* Effect.forkScoped(station(
      Effect.andThen(Effect.sync(() => lives.push("capture")), Effect.never),
      Effect.gen(function*() {
        lives.push("agent")
        yield* Effect.sleep("300 millis")
        yield* crash
        return yield* Effect.never
      })
    ))
    yield* soon(() => lives.length >= 4)
    return lives.filter((life) => life === "capture").length >= 2 &&
        lives.filter((life) => life === "agent").length >= 2
      ? undefined
      : `${lives}`
  }).pipe(Effect.scoped),
  "one that starts again by itself": Effect.gen(function*() {
    const lives: Array<string> = []
    yield* Effect.forkScoped(keepGoing(Effect.gen(function*() {
      const { id } = yield* Page.Page
      lives.push(id)
      yield* Effect.sleep("200 millis")
      yield* crash
      return yield* Effect.never
    })))
    yield* soon(() => lives.length >= 3)
    // As many as there were lives: a dead browser that is given again would be one life after another in it.
    return is([lives.length, new Set(lives).size], [3, 3])
  }).pipe(Effect.scoped),
  "beginning again in a dead one is slow, and says so": Effect.gen(function*() {
    const lives: Array<string> = []
    const said: Array<string> = []
    const wrong = Effect.sync(() => lives.push("one")).pipe(
      Effect.andThen(crash),
      Effect.andThen(Effect.never),
      Browser.untilLost,
      Effect.forever,
      Effect.provide(local)
    )
    const listening = Logger.layer([Logger.make(({ message }) => {
      said.push(String(message))
    })])
    yield* Effect.forkScoped(Effect.provide(wrong, listening))
    yield* soon(() => said.length > 0)
    yield* Effect.sleep("2 seconds")
    return is([lives.length, said.length < 5, /provide the browser inside/.test(said[0] ?? "")], [1, true, true])
  }).pipe(Effect.scoped),
  "each time it is provided, another browser": Effect.gen(function*() {
    const id = Effect.map(Page.Page, ({ id }) => id)
    const mine = Effect.provide(id, Chromium.layer.pipe(Layer.provide(NodeServices.layer)))
    return is(new Set(yield* Effect.all([id, mine, mine], { concurrency: 3 })).size, 3)
  }),
  "a new one before the old one goes": Effect.gen(function*() {
    let opened = 0
    const id = Effect.map(Page.Page, ({ id }) => id)
    const browsers = yield* Browser.keep(Layer.tap(local, () =>
      Effect.sync(() => {
        opened++
      })))
    const [started, refreshed] = [yield* Deferred.make<void>(), yield* Deferred.make<void>()]
    const old = yield* Effect.forkChild(
      Effect.gen(function*() {
        const first = yield* id
        yield* Deferred.succeed(started, undefined)
        yield* Deferred.await(refreshed)
        yield* Effect.sleep("300 millis")
        return [first, yield* Page.evaluate(Any, () => 1 + 1)]
      }).pipe(Effect.provide(browsers.get)),
      { startImmediately: true }
    )
    yield* Deferred.await(started)
    yield* browsers.refresh
    const second = yield* id.pipe(Effect.provide(browsers.get))
    yield* Deferred.succeed(refreshed, undefined)
    const [first, two] = yield* Fiber.join(old)
    // The end of the old one, or of one that nobody uses, does nothing to the new one.
    yield* Effect.sleep("300 millis")
    const third = yield* id.pipe(Effect.provide(browsers.get))
    const before = opened
    yield* browsers.refresh
    yield* Effect.sleep("300 millis")
    yield* id.pipe(Effect.provide(browsers.get))
    return first !== second && two === 2
      ? is([second === third, before, opened], [true, 2, 3])
      : `${first} ${second} ${two}`
  }).pipe(Effect.scoped),
  "one that runs already": Effect.gen(function*() {
    const { layer, own } = yield* attached
    return yield* Effect.gen(function*() {
      const before = (yield* Browser.pages).length
      const inside = yield* Effect.gen(function*() {
        yield* Page.goto("https://mail.example")
        yield* Page.waitFor(Locator.role("heading", { name: "Inbox" }))
        const subjects = yield* Page.evaluate(
          Any,
          () => Array.from(document.querySelectorAll<HTMLElement>(".unread .subject"), (subject) => subject.innerText)
        )
        return [subjects, (yield* Browser.pages).length]
      }).pipe(Effect.provide(own))
      yield* Effect.sleep("200 millis")
      return is([before, inside, (yield* Browser.pages).length], [1, [["Hello", "Invoice"], 2], 1])
    }).pipe(web, Effect.provide(layer))
  }).pipe(Effect.provide(NodeServices.layer)),
  "a rule reaches what was open before": Effect.gen(function*() {
    const { layer, own } = yield* attached
    const { seen, url } = yield* senders
    return yield* Effect.gen(function*() {
      yield* opened(url)
      const go = Effect.provideService(Page.click(Locator.text("Go")), Page.Page, yield* Page.Page)
      const from = yield* heldBack(7, go).pipe(Effect.provide(own))
      const wrong = is([from, seen.filter((path) => path.includes("/from"))], [
        ["beacon", "frame", "image", "other", "page", "service", "worker"],
        []
      ])
      // Out of reach for Chrome, so a program with a rule doesn't begin, and one without goes on.
      yield* share
      const [error, title] = yield* Effect.all([
        Page.title.pipe(Browser.onRequest("*", Browser.pass), Effect.flip),
        Page.title
      ], { concurrency: 1 }).pipe(Effect.provide(own))
      return wrong ?? is([/the shared worker http:\S+\/shared\.js was there/.test(error.message), title], [true, ""])
    }).pipe(Effect.provide(layer))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  "nothing runs there": Effect.gen(function*() {
    const error = yield* Page.title.pipe(
      Effect.provide(Browser.layerUrl("http://127.0.0.1:1")),
      Effect.provide(FetchHttpClient.layer),
      Effect.flip
    )
    return error._tag === "BrowserLost" && /127\.0\.0\.1/.test(error.message) ? undefined : error.message
  }),
  "no Chromium there": Effect.gen(function*() {
    const error = yield* Page.title.pipe(
      Effect.provide(Chromium.layerCommand(ChildProcess.make("/no/such/chrome", []))),
      Effect.provide(NodeServices.layer),
      Effect.flip
    )
    const wrong = yield* Page.title.pipe(
      Effect.provide(Chromium.layerCommand(ChildProcess.make("/bin/ls", ["/no/such/folder"]))),
      Effect.provide(NodeServices.layer),
      Effect.flip
    )
    return error._tag === "ChromiumError" && wrong._tag === "ChromiumError" ? undefined : `${error._tag} ${wrong._tag}`
  }),
  "a profile to keep": Effect.gen(function*() {
    const folder = yield* Effect.flatMap(FileSystem.FileSystem, (fs) => fs.makeTempDirectoryScoped())
    const inIt = <A, E, R>(program: Effect.Effect<A, E, R>) =>
      Effect.andThen(Page.goto("https://club.example"), program).pipe(
        web,
        Effect.provide(flagged(`--user-data-dir=${folder}`))
      )
    yield* inIt(Page.evaluate(Any, () => {
      document.cookie = "who=ada; max-age=999"
      localStorage.setItem("who", "ada")
    }))
    return is(yield* inIt(Page.evaluate(Any, () => [document.cookie, localStorage.getItem("who")])), ["who=ada", "ada"])
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  "temporary files in a folder with a long name": Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const directory = `${yield* fs.makeTempDirectoryScoped()}/${"long".repeat(10)}`
    yield* fs.makeDirectory(directory)
    const there = FileSystem.FileSystem.of({
      ...fs,
      makeTempDirectory: (options) => fs.makeTempDirectory({ ...options, directory })
    })
    const title = yield* Page.goto("https://news.example").pipe(
      Effect.andThen(Page.title),
      web,
      Effect.provide(Chromium.layer),
      Effect.provideService(FileSystem.FileSystem, there)
    )
    // On Linux, Chrome then keeps to the usual folder, and leaves the one of its socket there.
    const usual = tmpdir()
    const left = (yield* fs.readDirectory(usual)).filter((name) => /chrom/i.test(name) && !name.startsWith("effect-"))
    yield* Effect.forEach(left, (name) => fs.remove(`${usual}/${name}`, { recursive: true }), { concurrency: 1 })
    return is([title, yield* fs.readDirectory(directory), left.length <= 1], ["News", [], true])
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  "another provider inside a program": Effect.gen(function*() {
    const other = Browser.layer.pipe(
      Layer.provide(Layer.unwrap(Effect.map(Chromium.headless, Chromium.socket))),
      Layer.provide(NodeServices.layer)
    )
    const ids = Effect.zip(Effect.map(Page.Page, ({ id }) => id), Effect.map(Browser.pages, (pages) => pages.length))
    const [mine, its] = [yield* ids, yield* ids.pipe(Effect.provide(other))]
    return mine[0] !== its[0] && its[1] === 1 ? undefined : `${mine} ${its}`
  }),
  "a new tab inside a new tab": Effect.gen(function*() {
    const id = Effect.map(Page.Page, ({ id }) => id)
    const count = Effect.map(Browser.pages, (pages) => pages.length)
    const both = Effect.zip(id, count)
    const [outer, inner] = yield* Effect.zip(both, both.pipe(Effect.provide(Page.layer))).pipe(
      Effect.provide(Page.layer)
    )
    return is([outer[0] !== inner[0], outer[1], inner[1], yield* count], [true, 2, 3, 1])
  }),
  "ten tabs at most": Effect.gen(function*() {
    yield* Page.goto("https://tabs.example")
    for (let i = 0; i < 14; i++) {
      yield* Page.evaluate(Any, () => {
        open("/new")
      }).pipe(Effect.ignore)
    }
    yield* Effect.sleep("1 second")
    return is((yield* Browser.pages).length, 10)
  }).pipe(tenTabs),
  "a page that hangs": Effect.gen(function*() {
    yield* Page.goto("https://news.example")
    const context = yield* Layer.build(Page.layer)
    return yield* Effect.gen(function*() {
      yield* Page.goto("https://news.example")
      yield* Page.send("Runtime.evaluate", { expression: "setTimeout(() => { for (;;) {} })" })
      yield* Effect.sleep("100 millis")
      const stuck = yield* Page.title.pipe(Effect.timeoutOption("1 second"))
      const from = yield* Clock.currentTimeMillis
      const closed = yield* Page.close.pipe(Effect.exit, Effect.timeoutOption("5 seconds"))
      const took = (yield* Clock.currentTimeMillis) - from
      return Option.isNone(stuck) && Option.isSome(closed) && Exit.isSuccess(closed.value) && took < 3000
        ? undefined
        : `title ${stuck._tag}, close ${closed._tag} after ${took} ms`
    }).pipe(Effect.provideContext(context))
  }).pipe(Effect.scoped)
})
