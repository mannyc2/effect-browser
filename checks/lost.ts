/** Browsers and tabs that end, are shared, are replaced, or run already. */
import { Chromium } from "@effect-browser/chromium"
import { NodeServices } from "@effect/platform-node"
import {
  Clock,
  Deferred,
  Effect,
  Exit,
  Fiber,
  FileSystem,
  Layer,
  Logger,
  Option,
  Redacted,
  Schema,
  Scope,
  Stream
} from "effect"
import { Browser, Locator, Page, type PageError } from "effect-browser"
import { FetchHttpClient, HttpClient, HttpClientResponse } from "effect/http"
import { ChildProcess } from "effect/process"
import { Socket } from "effect/socket"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { inspect } from "node:util"
import { another as local, attached, flagged, html, is, pages, runAll } from "./harness.ts"
import { run as keepGoing } from "./programs/11-keep-going.ts"
import { tenTabs } from "./programs/swaps.ts"
import { station } from "./programs/t9-station.ts"
import { heldBack, opened, senders, share } from "./servers.ts"
import { address, service } from "./service.ts"
import { web } from "./web.ts"

const Any = Schema.Any
const soon = (holds: () => boolean) =>
  Effect.sleep("50 millis").pipe(Effect.repeat({ until: () => holds() }), Effect.timeoutOption("40 seconds"))
const crash = Browser.send("Browser.crash").pipe(Effect.ignore)
/** A connection that takes nothing and gives nothing any more, once it is silent, and doesn't end either. */
const silenced = (isSilent: () => boolean) =>
  Layer.effect(
    Socket.Socket,
    Effect.map(Socket.Socket, ({ reader, writer }) => {
      const unlessSilent = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
        Effect.suspend(() => isSilent() ? Effect.never : effect)
      return Socket.make({
        reader: Effect.map(reader, ({ pull, upgrade }) => ({
          upgrade,
          pull: Effect.flatMap(pull, (messages) => unlessSilent(Effect.succeed(messages)))
        })),
        writer: Effect.map(writer, ({ write, writeAll }) => ({
          write: (chunk) => unlessSilent(write(chunk)),
          writeAll: (chunks) => unlessSilent(writeAll(chunks))
        }))
      })
    })
  )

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
  "what waits and what comes later, once its scope has closed": Effect.gen(function*() {
    const scope = yield* Scope.make()
    const services = yield* Layer.buildWithScope(local, scope)
    type Use = Effect.Effect<unknown, PageError.PageError, Browser.Browser | Page.Page | Scope.Scope>
    const reasons = (uses: ReadonlyArray<Use>) =>
      Effect.forEach(uses, (use) => Effect.map(Effect.flip(use), ({ reason }) => reason._tag), {
        concurrency: uses.length
      }).pipe(Effect.scoped, Effect.provideContext(services))
    const waits: ReadonlyArray<Use> = [
      Page.waitFor(Locator.text("never there")),
      Stream.runDrain(Page.screencast),
      Stream.runDrain(Page.changes),
      Layer.build(Page.layerOpenedBy(Effect.void))
    ]
    const waiting = yield* Effect.forkChild(reasons(waits), { startImmediately: true })
    yield* Effect.sleep("500 millis")
    yield* Scope.close(scope, Exit.void)
    const all = yield* Effect.all([
      Fiber.join(waiting),
      reasons([...waits, Page.title, Page.still, Page.click(Locator.text("never there")), Layer.build(Page.layer)])
    ], { concurrency: 1 }).pipe(Effect.timeout("5 seconds"))
    return is(all.flat(), Array(12).fill("BrowserLost"))
  }),
  "events and new tabs end with the browser": Effect.gen(function*() {
    const told = Effect.all([Stream.runCollect(Page.events), Stream.runCollect(Browser.opened)], { concurrency: 2 })
    const before = yield* Effect.forkChild(told, { startImmediately: true })
    yield* Page.goto("https://news.example")
    yield* crash
    const [events, opened] = yield* Fiber.join(before).pipe(Effect.timeout("30 seconds"))
    const later = yield* told.pipe(Effect.timeout("5 seconds"))
    return is([events.some(({ _tag }) => _tag === "Loaded"), opened, later], [true, [], [[], []]])
  }),
  "a connection that goes silent": Effect.gen(function*() {
    let isSilent = false
    const silent = Browser.layer.pipe(
      Layer.provide(silenced(() => isSilent)),
      Layer.provide(Layer.unwrap(Effect.map(Chromium.headless, Chromium.socket))),
      Layer.provide(NodeServices.layer)
    )
    const isOpen = yield* Deferred.make<void>()
    const inTab = Effect.andThen(Deferred.succeed(isOpen, undefined), Effect.never).pipe(Effect.provide(Page.layer))
    const opening = Effect.gen(function*() {
      yield* Deferred.await(isOpen)
      isSilent = true
      return yield* Page.title.pipe(Effect.provide(Page.layer))
    })
    // Not a child of this one, which would wait for it even after the timeout.
    const program = yield* Effect.all([inTab, opening], { concurrency: 2 }).pipe(
      Effect.provide(silent),
      Effect.forkDetach({ startImmediately: true })
    )
    yield* Deferred.await(isOpen)
    yield* Effect.sleep("200 millis")
    // Three seconds for both tabs, three for the connection, and what a slow machine needs to end Chrome.
    const ended = yield* Effect.timeoutOption(Fiber.interrupt(program), "15 seconds")
    return Option.isSome(ended) ? undefined : "it hasn't ended after 15 seconds"
  }),
  "a tab closed twice": Effect.gen(function*() {
    const twice = Effect.andThen(Page.close, Page.close)
    const { reason } = yield* Effect.andThen(twice, Page.title).pipe(Effect.flip, Effect.provide(Page.layer))
    return is([reason._tag, (yield* Browser.pages).length], ["PageGone", 1])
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
          if ((yield* Browser.pages).length !== 1) return yield* Effect.fail("it is still among the open ones")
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
  "a box in a tab that somebody else has": Effect.gen(function*() {
    const { layer, own } = yield* attached
    return yield* Effect.gen(function*() {
      const tab = yield* Page.Page
      const asks = yield* Page.on("Page.javascriptDialogOpening").pipe(
        Stream.runHead,
        Effect.forkChild({ startImmediately: true })
      )
      const sure = yield* Page.evaluate(Any, () => confirm("Sure?")).pipe(
        Effect.provideService(Page.Page, tab),
        Effect.provide(own) // a second program, which does nothing there
      )
      // Where no window can show the box, the second program can't know that somebody will answer, and says no.
      const { hasBrowserHandler } = Option.getOrThrow(yield* Fiber.join(asks))
      return is(sure, hasBrowserHandler)
    }).pipe(Browser.onDialog(() => Effect.delay(Effect.succeed(true), "500 millis")), Effect.provide(layer))
  }).pipe(Effect.provide(NodeServices.layer)),
  "a rule in a Chrome that somebody else uses": Effect.gen(function*() {
    const { layer, own } = yield* attached
    const [theirs, mine] = [yield* senders, yield* senders]
    const asked = ({ seen }: typeof mine) => seen.filter((path) => path.includes("/from"))
    return yield* Effect.gen(function*() {
      yield* opened(theirs.url)
      yield* share
      const go = Page.click(Locator.text("Go")).pipe(
        Effect.andThen(soon(() => asked(theirs).length >= 8)),
        Effect.provideService(Page.Page, yield* Page.Page)
      )
      return yield* Effect.gen(function*() {
        const others = yield* heldBack(0, go)
        yield* opened(mine.url)
        const from = yield* heldBack(7)
        return is([others, asked(theirs).length, from, asked(mine)], [
          [],
          8,
          ["beacon", "frame", "image", "other", "page", "service", "worker"],
          []
        ])
      }).pipe(Effect.provide(own))
    }).pipe(Effect.provide(layer))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  "a rule reaches what was open before": Effect.gen(function*() {
    const { layer, port } = yield* attached
    const { seen, url } = yield* senders
    return yield* Effect.gen(function*() {
      yield* opened(url)
      const { webSocketDebuggerUrl } = yield* HttpClient.get(`http://127.0.0.1:${port}/json/version`).pipe(
        Effect.flatMap(HttpClientResponse.schemaBodyJson(Schema.Struct({ webSocketDebuggerUrl: Schema.String }))),
        Effect.provide(FetchHttpClient.layer)
      )
      // As a provider gives it, for this program alone.
      const own = Browser.layer.pipe(
        Layer.provide(Socket.layerWebSocket(webSocketDebuggerUrl)),
        Layer.provide(Socket.layerWebSocketConstructorGlobal)
      )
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
      return wrong ??
        is([/the shared worker http:\S+\/shared\.js was there/.test(error.message), title], [true, "Start"])
    }).pipe(Effect.provide(layer))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  "a service that wants a path, a key and a password": Effect.gen(function*() {
    const { layer, port } = yield* attached
    return yield* Effect.gen(function*() {
      const hosted = Browser.layerUrl(address(yield* service(port)))
      const tab = Effect.map(Page.Page, ({ id }) => id)
      const two = Effect.all([tab, Effect.provide(tab, hosted), Page.evaluate(Any, () => 1 + 1)], { concurrency: 1 })
      const [outer, inner, sum] = yield* two.pipe(Effect.provide(hosted), Effect.provide(FetchHttpClient.layer))
      return is([outer === inner, sum], [false, 2]) // the same layer inside itself is a tab of its own
    }).pipe(Effect.scoped, Effect.provide(layer))
  }),
  "nothing runs there": Effect.gen(function*() {
    const error = yield* Page.title.pipe(
      Effect.provide(Browser.layerUrl("http://127.0.0.1:1")),
      Effect.provide(FetchHttpClient.layer),
      Effect.flip
    )
    return error._tag === "BrowserLost" && /127\.0\.0\.1/.test(error.message) ? undefined : error.message
  }),
  "an address whose secrets nobody sees": Effect.gen(function*() {
    const addresses = [
      "http://ada:hunter2@127.0.0.1:1/hunter2?token=hunter2",
      "ws://ada:hunter2@127.0.0.1:1/hunter2?token=hunter2",
      "ws://127.0.0.1:hunter2",
      "htp://127.0.0.1/hunter2",
      "hunter2"
    ]
    const errors = yield* Effect.forEach(
      addresses.flatMap((url) => [url, Redacted.make(url)]),
      (url) =>
        Page.title.pipe(Effect.provide(Browser.layerUrl(url)), Effect.provide(FetchHttpClient.layer), Effect.flip),
      { concurrency: 1 }
    )
    const shown = errors.map((error) => `${error.message} ${JSON.stringify(error)} ${inspect(error, { depth: 9 })}`)
    return is([
      errors.map(({ _tag }) => _tag),
      shown.filter((words) => words.includes("hunter2")),
      errors.slice(0, 4).filter(({ message }) => message.includes("//127.0.0.1:1")).length
    ], [Array(10).fill("BrowserLost"), [], 4])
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
  "a profile that another Chrome has open": Effect.gen(function*() {
    // What an installed Chrome does then: it says so where nobody expects an error, and ends as if all were well.
    const says = ["-c", "echo Opening in existing browser session.", "--user-data-dir=/nowhere"]
    const { message } = yield* Page.title.pipe(
      Effect.provide(Chromium.layerCommand(ChildProcess.make("/bin/sh", says))),
      Effect.provide(NodeServices.layer),
      Effect.flip
    )
    return is(message.split("\n"), [
      "Chromium ended while it started. Its profile may be open in another Chrome.",
      "Opening in existing browser session."
    ])
  }),
  "a program that is killed": Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const folder = yield* fs.makeTempDirectoryScoped()
    const program = yield* ChildProcess.make(process.execPath, [join(import.meta.dirname, "killed.ts")], {
      cwd: import.meta.dirname,
      env: { TMPDIR: folder },
      extendEnv: true
    })
    const said = yield* program.stdout.pipe(Stream.decodeText(), Stream.splitLines, Stream.runHead)
    const chrome = Number(Option.getOrUndefined(said))
    const profiles = Effect.map(fs.readDirectory(folder), (all) => all.filter((name) => name.startsWith("effect-")))
    const isRunning = Effect.sync(() => {
      try {
        return process.kill(chrome, 0)
      } catch {
        return false
      }
    })
    const left = Effect.all([isRunning, Effect.map(profiles, ({ length }) => length)], { concurrency: 1 })
    const before = yield* left
    yield* program.kill({ killSignal: "SIGKILL" })
    // Something else looks after both, so this has to wait for it.
    const isGone = ([runs, folders]: readonly [boolean, number]) => !runs && folders === 0
    yield* left.pipe(Effect.delay("100 millis"), Effect.repeat({ until: isGone }), Effect.timeoutOption("20 seconds"))
    return is([before, yield* left], [[true, 1], [false, 0]])
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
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
  "a new tab that a limit closes": Effect.gen(function*() {
    const limit = Effect.flatMap(Browser.pages, ({ length }) => length > 1 ? Page.close : Effect.void)
    const { reason } = yield* Page.title.pipe(
      Effect.provide(Page.layer),
      Effect.flip,
      Browser.onPage(limit),
      Effect.timeout("20 seconds")
    )
    return is([reason._tag, (yield* Browser.pages).length], ["PageGone", 1])
  }),
  "two links followed at once": Effect.gen(function*() {
    yield* Page.goto("https://start.example/")
    const titles = yield* Effect.forEach(
      ["One", "Other"],
      (name) => Page.title.pipe(Effect.provide(Page.layerOpenedBy(Page.click(Locator.text(name))))),
      { concurrency: 2 }
    )
    return is([titles, (yield* Browser.pages).length], [["One", "Other"], 1])
  }).pipe(pages({
    "start.example/": html(
      "Start",
      `<a href="/one" target="_blank">One</a> <a href="/other" target="_blank">Other</a>`
    ),
    "start.example/one": html("One", ""),
    "start.example/other": html("Other", "")
  })),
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
