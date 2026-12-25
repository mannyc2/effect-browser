/** Request rules, wherever a request comes from, and what stands around them. */
import { Effect, Layer, Schedule, Schema, Stream } from "effect"
import { Browser, Locator, Page } from "effect-browser"
import { HttpClient, HttpClientResponse, HttpRouter, HttpServerResponse } from "effect/http"
import { type Check, html, is, pages, runAll } from "./harness.ts"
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
    const run = Page.evaluate(Schema.Any, () => [confirm("Sure?"), prompt("Name?"), alert("Hi")])
    const [usual, yes, text] = [
      yield* run,
      yield* run.pipe(sayYes),
      yield* run.pipe(Browser.onDialog(({ kind }) => Effect.succeed(kind === "prompt" ? "Ada" : false)))
    ]
    return is([usual, yes, text], [[false, null, null], [true, "", null], [false, "Ada", null]])
  }).pipe(pages({ "start.example/": html("Start", "x") })),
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
      (going) =>
        Effect.map(Effect.flip(going), ({ reason }) => reason._tag === "NotLoaded" ? reason.why : reason._tag),
      { concurrency: 1 }
    ).pipe(Browser.onDialog(() => Effect.succeed(false)))
    return is([refused, yield* Page.textOf(Locator.label("Name"))], [refused.map(() => "net::ERR_ABORTED"), "x"])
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
