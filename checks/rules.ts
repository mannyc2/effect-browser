/** Request rules, wherever a request comes from, and what stands around them. */
import { Deferred, Effect, Fiber, Layer, Logger, Schedule, Schema, Stream } from "effect"
import { Browser, Locator, Page } from "effect-browser"
import { HttpClient, HttpClientResponse, HttpRouter, HttpServerResponse } from "effect/http"
import { another, type Check, html, is, pages, runAll } from "./harness.ts"
import {
  careful,
  cookies,
  darkAndWide,
  fakeCart,
  freeShipping,
  madeUp,
  noImages,
  noSignIns,
  sayYes
} from "./programs/swaps.ts"
import { heldBack, opened, senders, serving, share, soon } from "./servers.ts"

const js = (source: string) => HttpServerResponse.text(source, { contentType: "text/javascript" })
const shown = (pattern: RegExp) =>
  Page.waitFor(Locator.text(pattern)).pipe(Effect.timeout("20 seconds"), Effect.andThen(Page.text))
const ask = (from: string) => `fetch("https://api.example/n?from=${from}").then((r) => r.text(), (e) => "failed " + e)`

const network = Layer.succeed(
  HttpClient.HttpClient,
  HttpClient.make((request) =>
    Effect.succeed(
      HttpClientResponse.fromWeb(
        request,
        new Response("{\"cost\":4}", { headers: { "content-type": "application/json", "x-real": "yes" } })
      )
    )
  )
)

/** Keeps what the log says of blocked requests. A browser logs where it was started, so this goes around its layer. */
const logging = (lines: Array<string>) =>
  Logger.layer([Logger.make(({ message }) => {
    const line = String(Array.isArray(message) ? message[0] : message)
    if (line.startsWith("Blocked")) lines.push(line)
  })])

const checks: Record<string, Check> = {
  "workers, frames and tabs": Effect.gen(function*() {
    const seen: Array<string> = []
    yield* Effect.gen(function*() {
      yield* Page.goto("https://site.example/")
      yield* shown(/worker: 7/)
      yield* shown(/shared: 7/)
      yield* shown(/frame: 7/)
      yield* shown(/service: 7/)
    }).pipe(pages({
      "site.example/": html(
        "Site",
        `<p id="a"></p><p id="b"></p><p id="c"></p><p id="d"></p><iframe src="https://other.example/" hidden></iframe><script>
        const say = (id, name) => (e) => { document.getElementById(id).textContent = name + ": " + (e.data ?? e) }
        new Worker("/worker.js").onmessage = say("a", "worker")
        const s = new SharedWorker("/shared.js"); s.port.onmessage = say("b", "shared"); s.port.start()
        onmessage = say("c", "frame")
        navigator.serviceWorker.addEventListener("message", say("d", "service"))
        navigator.serviceWorker.register("/service.js").then(() => navigator.serviceWorker.ready).then((r) => r.active.postMessage("go"), say("d", "service"))
      </script>`
      ),
      "site.example/worker.js": js(`${ask("worker")}.then((t) => postMessage(t))`),
      "site.example/shared.js": js(`onconnect = (e) => ${ask("shared")}.then((t) => e.ports[0].postMessage(t))`),
      "site.example/service.js": js(`onmessage = (e) => ${ask("service")}.then((t) => e.source.postMessage(t))`),
      "other.example/": html("Other", `<script>${ask("frame")}.then((t) => parent.postMessage(t, "*"))</script>`),
      ...Object.fromEntries(
        ["worker", "shared", "service", "frame"].map((
          from
        ) => [`api.example/n?from=${from}`, HttpServerResponse.text("7")])
      )
    }, seen))
    return is(seen.filter((url) => url.startsWith("api")).length, 4)
  }),
  "a later rule reaches all that is open": Effect.gen(function*() {
    const { seen, url } = yield* senders
    yield* opened(url)
    yield* share
    const from = yield* heldBack(8)
    return is([from, seen.filter((path) => path.includes("/from"))], [
      ["beacon", "frame", "image", "other", "page", "service", "shared", "worker"],
      []
    ])
  }).pipe(Effect.scoped, Effect.provide(another)),
  "a rule that ends undecided blocks": Effect.gen(function*() {
    const button = (name: string) =>
      `<button onclick="fetch('/${name}').then(() => 'went', () => 'blocked').then((how) => {
        document.querySelector('p').textContent += '${name} ' + how + '. '
      })">${name}</button>`
    const { seen, url } = yield* serving({ "/": `<title>Start</title><p></p>${button("ended")}${button("stopped")}` })
    /** Presses a button with a rule around it that never decides, until that is asked. */
    const pressing = Effect.fnUntraced(function*(name: string, then: Effect.Effect<void>) {
      const asked = yield* Deferred.make<void>()
      const thinks = Effect.andThen(Deferred.succeed(asked, undefined), Effect.never)
      yield* Page.click(Locator.role("button", { name })).pipe(
        Effect.andThen(Deferred.await(asked)),
        Effect.andThen(then),
        Browser.onRequest(`*/${name}`, thinks),
        Effect.raceFirst(Effect.andThen(Deferred.await(asked), Effect.sleep("300 millis")))
      )
    })
    yield* Effect.gen(function*() {
      yield* Page.goto(url)
      yield* pressing("ended", Effect.void)
      yield* shown(/ended \w+\./)
      yield* pressing("stopped", Effect.never)
      yield* shown(/stopped \w+\./)
    }).pipe(Browser.onRequest("*", Browser.pass))
    const said = yield* Page.evaluate(Schema.String, () => document.querySelector("p")!.textContent)
    return is([said, seen.filter((path) => /ended|stopped/.test(path))], ["ended blocked. stopped blocked. ", []])
  }).pipe(Effect.scoped, Effect.provide(another)),
  "another site says itself what it allows": Effect.gen(function*() {
    const { url } = yield* serving({ "/": "<title>Start</title>" })
    const api = yield* serving({}, (path) => ({
      ...path === "/yes" && { "access-control-allow-origin": "*", "access-control-allow-methods": "DELETE" },
      "access-control-max-age": "0"
    }))
    const remove = (path: string) =>
      Page.evaluate(
        Schema.String,
        (url) => fetch(url, { method: "DELETE" }).then((answer) => answer.text(), () => "refused"),
        api.url + path
      )
    const made = HttpServerResponse.text("made up")
    yield* Page.goto(url)
    const alone = [yield* remove("/yes"), yield* remove("/no")]
    const alike = api.seen.splice(0)
    const passed = yield* Effect.all([remove("/yes"), remove("/no")], { concurrency: 1 }).pipe(
      Browser.onRequest("*", Browser.pass)
    )
    const same = is([passed, api.seen.splice(0)], [alone, alike])
    const answered = yield* remove("/no").pipe(Browser.onRequest("*/no", made))
    // It says yes in place of the site, and then has the request go there.
    const half = yield* remove("/no").pipe(
      Browser.onRequest("*/no", ({ method }) => method === "OPTIONS" ? Effect.succeed(made) : Browser.pass)
    )
    return same ?? is([alone, alike, answered, half, api.seen], [
      ["7", "refused"],
      ["OPTIONS /yes", "DELETE /yes", "OPTIONS /no"],
      "made up",
      "refused",
      []
    ])
  }).pipe(Effect.scoped, Effect.provide(another)),
  "a rule that Chrome refuses fails the program": Effect.gen(function*() {
    let ran = false
    const program = Effect.sync(() => {
      ran = true
    })
    const { message } = yield* Effect.flip(
      program.pipe(Browser.onRequest({ resourceType: "WebSocket" }, Browser.block))
    )
    return is([message.replace(/:.*/, ""), ran], ["Couldn't hold requests back", false])
  }),
  "a picked file never looks empty": Effect.gen(function*() {
    const lines: Array<string> = []
    const seen: Array<string> = []
    const result = yield* Effect.gen(function*() {
      yield* Page.goto("https://start.example/")
      const { root } = yield* Page.send("DOM.getDocument")
      const { nodeId } = yield* Page.send("DOM.querySelector", { nodeId: root.nodeId, selector: "input" })
      yield* Page.send("DOM.setFileInputFiles", { nodeId, files: [import.meta.filename] })
      const send = Page.click(Locator.text("Send"))
      yield* send.pipe(
        Effect.andThen(soon(() => lines.length > 0)),
        Browser.onRequest("*/send", ({ text }) =>
          Effect.map(text, (text) => {
            seen.push(`read ${text.length}`)
            return html("Read", "")
          }))
      )
      const stayed = yield* Page.title
      yield* send.pipe(
        Effect.andThen(shown(/It is there/)),
        Browser.onRequest("*/send", ({ method }) => {
          seen.push(method)
          return Effect.succeed(html("Sent", "It is there"))
        })
      )
      return [stayed, yield* Page.title]
    }).pipe(
      pages({
        "start.example/": html(
          "Start",
          `<form method="post" action="/send" enctype="multipart/form-data"><input type="file" name="f"><button>Send</button></form>`
        )
      }),
      Effect.provide(another),
      Effect.provide(logging(lines))
    )
    return is([result, seen, lines], [
      ["Start", "Sent"],
      ["POST"],
      ["Blocked POST https://start.example/send, as its rule failed."]
    ])
  }),
  "an answer that can't be given fails at once": Effect.gen(function*() {
    const lines: Array<string> = []
    const answers: Record<string, HttpServerResponse.HttpServerResponse> = {
      "start.example/": html("Start", ""),
      "start.example/999": HttpServerResponse.text("x", { status: 999 }),
      "start.example/299": HttpServerResponse.text("x", { status: 299 }),
      "start.example/broken": HttpServerResponse.stream(Stream.fail("no more"))
    }
    const how = yield* Effect.gen(function*() {
      yield* Page.goto("https://start.example/")
      return yield* Page.evaluate(Schema.Any, () =>
        Promise.all(["/999", "/299", "/broken"].map((path) =>
          Promise.race([
            fetch(path).then(() => "went", () => "failed"),
            new Promise((resolve) => setTimeout(() => resolve("waits"), 5000))
          ])
        )))
    }).pipe(pages(answers), Effect.provide(another), Effect.provide(logging(lines)))
    return is([how, lines.sort()], [
      ["failed", "failed", "failed"],
      ["299", "999", "broken"].map((path) => `Blocked GET https://start.example/${path}, as its answer can't be given.`)
    ])
  }),
  "an address with a user and a password": Effect.gen(function*() {
    yield* Page.goto("https://ada:secret@start.example/")
    return is(yield* Page.title, "GET")
  }).pipe(Browser.onRequest("*start.example/", ({ method }) => Effect.succeed(html(method, "")))),
  "every hop of a redirect": Effect.gen(function*() {
    const seen: Array<string> = []
    const last = yield* Effect.andThen(Page.goto("https://one.example/"), Page.url).pipe(pages({
      "one.example/": HttpServerResponse.redirect("https://two.example/", { status: 302 }),
      "two.example/": HttpServerResponse.redirect("https://three.example/", { status: 307 }),
      "three.example/": html("Three", "here")
    }, seen))
    return is([last, seen.filter((url) => !/favicon/.test(url))], ["https://three.example/", [
      "one.example/",
      "two.example/",
      "three.example/"
    ]])
  }),
  "what answered each hop of a redirect": Effect.gen(function*() {
    const answers = yield* Page.events.pipe(
      Stream.filter((event) => event._tag === "Responded"),
      Stream.map(({ status }) => status),
      Stream.take(2),
      Stream.runCollect,
      Effect.forkChild({ startImmediately: true })
    )
    yield* Page.goto("https://one.example/")
    return is(yield* Fiber.join(answers).pipe(Effect.timeout("10 seconds")), [302, 200])
  }).pipe(pages({
    "one.example/": HttpServerResponse.redirect("https://two.example/", { status: 302 }),
    "two.example/": html("Two", "here")
  })),
  "a site without its slash": Effect.gen(function*() {
    yield* Page.goto("https://start.example")
    return is(yield* Page.title, "Matched")
  }).pipe(Browser.onRequest("https://start.example", html("Matched", "")), pages({})),
  "a blocked hop stays on the page": Effect.gen(function*() {
    yield* Page.goto("https://start.example/")
    yield* Page.click(Locator.text("Go"))
    const error = yield* Effect.flip(Page.goto("https://one.example/"))
    return is([error.reason._tag, yield* Page.title], ["NotLoaded", "Start"])
  }).pipe(
    Browser.onRequest("https://accounts.google.com/*", Browser.block),
    pages({
      "start.example/": html("Start", `<a href="https://one.example/">Go</a>`),
      "one.example/": HttpServerResponse.redirect("https://accounts.google.com/signin", { status: 302 })
    })
  ),
  "a blocked site stays on the page": Effect.gen(function*() {
    yield* Page.goto("https://start.example/")
    yield* Page.click(Locator.text("Sign in"))
    const after = yield* Page.title
    const error = yield* Effect.flip(Page.goto("https://accounts.google.com/x"))
    return is([after, error.reason._tag, yield* Page.title, yield* Page.url], [
      "Start",
      "NotLoaded",
      "Start",
      "https://start.example/"
    ])
  }).pipe(
    noSignIns,
    pages({ "start.example/": html("Start", `<a href="https://accounts.google.com/signin">Sign in</a>`) })
  ),
  "what a server may have done isn't safe to do again": Effect.gen(function*() {
    // The computer of whoever runs this gets no file.
    yield* Browser.send("Browser.setDownloadBehavior", { behavior: "deny" })
    yield* Page.goto("https://start.example/")
    const errors = yield* Effect.forEach(
      ["done", "file", "blocked"],
      (path) => Effect.flip(Page.goto(`https://start.example/${path}`)),
      { concurrency: 1 }
    )
    const [, file] = errors
    return is([errors.map(({ isRetryable, reachedPage }) => [isRetryable, reachedPage]), yield* Page.title], [
      errors.map(() => [false, true]),
      "Start"
    ]) ?? (/a file to download/.test(file!.message) ? undefined : file!.message)
  }).pipe(
    Browser.onRequest("*/blocked", Browser.block),
    pages({
      "start.example/": html("Start", ""),
      "start.example/done": HttpServerResponse.empty({ status: 204 }),
      "start.example/file": HttpServerResponse.text("a,b", {
        contentType: "text/csv",
        headers: { "content-disposition": "attachment; filename=\"a.csv\"" }
      })
    })
  ),
  "a rule for a site without its slash, and for a path at any": Effect.gen(function*() {
    yield* Page.goto("https://start.example/")
    const name = yield* Page.evaluate(Schema.String, () => fetch("/api/user").then((answer) => answer.text()))
    return is([yield* Page.title, name], ["Start", "Ada"])
  }).pipe(
    Browser.onRequest("https://start.example", html("Start", "")),
    Browser.onRequest("/api/*", HttpServerResponse.text("Ada"))
  ),
  "answers, changes, limits": Effect.gen(function*() {
    yield* Page.goto("https://shop.example/")
    return is(
      yield* Page.evaluate(Schema.Any, async () => {
        const cart = await fetch("/api/cart").then((r) => r.json())
        const shipping = await fetch("/api/shipping").then(async (
          r
        ) => [r.headers.get("x-shipping"), r.headers.get("x-real"), await r.json()])
        const image = await new Promise((resolve) => {
          const i = new Image()
          i.onload = () => resolve("shown")
          i.onerror = () => resolve("blocked")
          i.src = "/a.png"
        })
        const bank = await Promise.all(
          ["GET", "POST"].map((method) =>
            fetch("https://bank.example/pay", { method, ...method === "POST" && { body: "x" } }).then(
              (r) => r.text(),
              () => "blocked"
            )
          )
        )
        return [cart, shipping, image, bank]
      }),
      [{ items: [] }, ["free", "yes", { cost: 4 }], "blocked", ["paid", "blocked"]]
    )
  }).pipe(
    noImages,
    fakeCart,
    freeShipping,
    careful((method) => method === "GET" ? Effect.succeed(true) : Effect.never),
    Effect.provide(network),
    pages({
      "shop.example/": html("Shop", "hi"),
      "shop.example/a.png": HttpServerResponse.empty(),
      "bank.example/pay": HttpServerResponse.text("paid")
    })
  ),
  "a site of your own as a router": Effect.gen(function*() {
    const routes = Layer.mergeAll(
      HttpRouter.add("GET", "/", html("Mine", `<a href="/item/3">Item</a>`)),
      HttpRouter.add("GET", "/item/:id", Effect.map(HttpRouter.params, ({ id }) => html(`Item ${id}`, "an item")))
    )
    return yield* madeUp(
      routes,
      Effect.gen(function*() {
        yield* Page.goto("https://shop.example/")
        yield* Page.click(Locator.text("Item"))
        const item = yield* Page.title
        yield* Page.goto("https://shop.example/nothing/here")
        return is([item, yield* Page.text], ["Item 3", "from the web"])
      })
    )
  }).pipe(pages({ "shop.example/nothing/here": html("Web", "from the web") })),
  "a rule that breaks blocks": Effect.gen(function*() {
    yield* Page.goto("https://start.example/")
    return is(
      yield* Page.evaluate(Schema.String, () => fetch("https://api.example/x").then(() => "went", () => "blocked")),
      "blocked"
    )
  }).pipe(
    Browser.onRequest("https://api.example/*", () => Effect.die("oh no")),
    pages({ "start.example/": html("Start", "x") })
  ),
  "a rule ends with its program": Effect.gen(function*() {
    yield* Page.goto("https://start.example/")
    const during = yield* Page.goto("https://a.example/").pipe(
      Effect.andThen(Page.title),
      Browser.onRequest("https://a.example/*", html("Inner", ""))
    )
    yield* Page.goto("https://a.example/")
    return is([during, yield* Page.title], ["Inner", "Outer"])
  }).pipe(pages({ "start.example/": html("Start", "x"), "a.example/": html("Outer", "") })),
  "what a form sends": Effect.gen(function*() {
    let sent = ""
    yield* Effect.gen(function*() {
      yield* Page.goto("https://start.example/")
      yield* Page.fill(Locator.label("Name"), "Ada Lovelace é")
      yield* Page.press("Enter")
    }).pipe(
      Browser.onRequest("https://start.example/send", (request) =>
        Effect.gen(function*() {
          const params = yield* request.urlParamsBody
          sent = `${request.method} ${JSON.stringify([...params])}`
          return html("Sent", "")
        })),
      pages({
        "start.example/": html(
          "Start",
          `<form method="post" action="/send"><label>Name <input name="name"></label></form>`
        )
      })
    )
    return is(sent, `POST [["name","Ada Lovelace é"]]`)
  }),
  "an answer read from what its rule opened": Effect.gen(function*() {
    let open = 0
    const file = Effect.acquireRelease(Effect.sync(() => ++open), () => Effect.sync(() => --open))
    const lines = Stream.fromSchedule(Schedule.spaced("50 millis")).pipe(
      Stream.take(5),
      Stream.map((i) => `<p>line ${i}, ${open} open</p>`),
      Stream.encodeText
    )
    const answer = Effect.as(file, HttpServerResponse.stream(lines, { contentType: "text/html" }))
    yield* Page.goto("https://start.example/").pipe(Browser.onRequest("https://start.example/", answer))
    return is([(yield* Page.text).split("\n"), open], [[0, 1, 2, 3, 4].map((i) => `line ${i}, 1 open`), 0])
  }),
  "dialogs": Effect.gen(function*() {
    yield* Page.goto("https://start.example/")
    const run = Page.evaluate(
      Schema.Any,
      () => [confirm("Sure?"), prompt("Name?"), prompt("Copies?", "1"), alert("Hi")]
    )
    const [usual, yes, text] = [
      yield* run,
      yield* run.pipe(sayYes),
      yield* run.pipe(Browser.onDialog(({ kind }) => Effect.succeed(kind === "prompt" ? "Ada" : false)))
    ]
    return is([usual, yes, text], [
      [false, null, null, null],
      [true, "", "1", null],
      [false, "Ada", "Ada", null]
    ])
  }).pipe(pages({ "start.example/": html("Start", "x") })),
  "OK to a prompt with a text in it": Effect.gen(function*() {
    yield* Page.goto("https://start.example/")
    const ask = Page.evaluate(Schema.Any, () => prompt("How many?", "1"))
    return is([yield* ask.pipe(sayYes), yield* ask], ["1", null])
  }).pipe(pages({ "start.example/": html("Start", "x") })),
  "the answer to a box that is gone": Effect.gen(function*() {
    yield* Page.goto("https://start.example/")
    const both = yield* Page.evaluate(Schema.Any, () => [confirm("first"), confirm("second")]).pipe(
      Effect.forkChild({ startImmediately: true })
    )
    yield* Effect.sleep("300 millis")
    yield* Page.send("Page.handleJavaScriptDialog", { accept: false })
    return is(yield* Fiber.join(both), [false, false])
  }).pipe(
    Browser.onDialog(({ message }) =>
      message === "first"
        ? Effect.delay(Effect.succeed(true), "800 millis")
        : Effect.delay(Effect.succeed(false), "1 second")
    ),
    pages({ "start.example/": html("Start", "x") })
  ),
  "leaving a page that asks": Effect.gen(function*() {
    yield* Page.goto("https://start.example/")
    yield* Page.fill(Locator.label("Name"), "x")
    yield* Page.goto("https://a.example/")
    return is(yield* Page.title, "Next")
  }).pipe(
    pages({
      "start.example/": html(
        "Start",
        `<label>Name <input></label><script>onbeforeunload = (e) => { e.preventDefault(); return "stay" }</script>`
      ),
      "a.example/": html("Next", "")
    })
  ),
  "a page that a rule doesn't let go": Effect.gen(function*() {
    yield* Page.goto("https://a.example/")
    yield* Page.goto("https://start.example/")
    yield* Page.fill(Locator.label("Name"), "x")
    const refused = yield* Effect.forEach(
      [Page.goto("https://a.example/"), Page.reload, Page.back],
      (going) => Effect.map(Effect.flip(going), ({ message }) => /net::ERR_ABORTED/.test(message) || message),
      { concurrency: 1 }
    ).pipe(Browser.onDialog(() => Effect.succeed(false)))
    return is([refused, yield* Page.textOf(Locator.label("Name"))], [[true, true, true], "x"])
  }).pipe(
    pages({
      "start.example/": html(
        "Start",
        `<label>Name <input></label><script>onbeforeunload = (e) => { e.preventDefault(); return "stay" }</script>`
      ),
      "a.example/": html("Next", "")
    }),
    Effect.timeout("20 seconds")
  ),
  "cookies, a theme and a size": Effect.gen(function*() {
    yield* Page.goto("https://start.example/")
    const seen = yield* Page.evaluate(Schema.Any, () => {
      document.cookie = "a=1"
      return [localStorage.getItem("theme"), innerWidth]
    })
    return is([seen, (yield* cookies).map(({ name }) => name)], [["dark", 1600], ["a"]])
  }).pipe(darkAndWide, pages({ "start.example/": html("Start", "x") })),
  "an address with a query": Effect.gen(function*() {
    yield* Page.goto("https://start.example/?a=1&b=[2]")
    return is(yield* Page.title, "Matched")
  }).pipe(Browser.onRequest("https://start.example/?a=1&b=*", html("Matched", "")), pages({}))
}
await runAll(checks)
