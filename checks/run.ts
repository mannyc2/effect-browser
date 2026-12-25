/** Runs the reference and sample programs in a real Chromium, on made-up pages, and checks what each one did. */
import { Clock, Effect, Fiber, Redacted, Schema, Stream } from "effect"
import { Browser, Locator, Page } from "effect-browser"
import { at, attached, type Check, is, runAll } from "./harness.ts"
import * as P from "./programs.ts"

const checks: Record<string, Check> = {
  "t1 add a to-do": P.addTodo.pipe(at("https://todo.example"), Effect.map((n) => is(n, 2))),
  "t3 cookies after a login": P.signedIn.pipe(
    at("https://club.example"),
    Effect.map((names) => is([...names].sort(), ["remember", "session"]))
  ),
  "t4 sold out": P.soldOut(
    Page.click(Locator.text("Check")).pipe(
      Effect.andThen(Page.waitFor(Locator.text(/out|stock|Failed/))),
      Effect.asVoid
    )
  ).pipe(
    at("https://shop.example/checkout"),
    Effect.andThen(Page.textOf(Locator.attr("id", "p"))),
    Effect.map((text) => is(text, "Sold out"))
  ),
  "t5 rename in a prompt": P.rename.pipe(at("https://docs.example"), Effect.as(undefined)),
  "t7 audit and stay on one site": P.audited(Effect.gen(function*() {
    yield* Page.goto("https://shop.example/start")
    return yield* Effect.flip(Page.goto("https://news.example"))
  })).pipe(Effect.map((error) => is(error.reason._tag, "Refused"))),
  "t8 follow a price": Effect.gen(function*() {
    const seen: Array<string> = []
    yield* Page.goto("https://coin.example").pipe(Effect.provideService(Page.Ready, Effect.void))
    yield* Page.follow(Page.textOf(Locator.testId("price"))).pipe(
      Stream.take(3),
      Stream.runForEach((price) => Effect.sync(() => seen.push(price))),
      Effect.timeout("20 seconds")
    )
    return seen.at(-1)! > seen[0]! ? undefined : `saw ${seen}`
  }),
  "02 sign in": P.signIn(Redacted.make("hunter2")).pipe(Effect.as(undefined)),
  "03 a table": P.prices.pipe(
    Effect.map((rows) => is(rows, [{ name: "Tea", price: 4.5 }, { name: "Coffee", price: 7.25 }]))
  ),
  "04 terms in a new tab": P.terms.pipe(
    at("https://shop.example/start"),
    Effect.flatMap((text) =>
      Effect.map(
        Effect.zip(Page.text, Browser.pages),
        ([after, pages]) => is([text, /Continued/.test(after), pages.length], ["Terms\nBe nice.", true, 1])
      )
    )
  ),
  "05 order once, when it can": P.order.pipe(
    at("https://shop.example/order"),
    Effect.andThen(Page.title),
    Effect.map((title) => is(title, "Ordered 1"))
  ),
  "10 a person signs in": Effect.gen(function*() {
    yield* Page.goto("https://shop.example/login")
    const waiting = yield* Effect.forkChild(P.handOver, { startImmediately: true })
    const held = yield* Effect.forkChild(Effect.andThen(Page.click(Locator.text("Sign in")), Clock.currentTimeMillis), {
      startImmediately: true
    })
    yield* Effect.sleep("300 millis")
    const before = yield* Page.url
    yield* Page.send("Runtime.evaluate", {
      expression:
        "document.body.innerHTML += '<p>Welcome</p><button id=b>Sign in</button>'; document.querySelector('form').remove()"
    })
    yield* Fiber.join(waiting)
    yield* Fiber.join(held)
    return is(before, "https://shop.example/login")
  }),
  "12 performed for viewers": P.watched(Redacted.make("hunter2")).pipe(
    Effect.timed,
    Effect.map(([took]) => String(took)),
    Effect.map((took) => Number.parseInt(took) > 3e9 ? undefined : `took only ${took}`)
  ),
  "setup before a new tab's first script": Effect.gen(function*() {
    const setup = Effect.gen(function*() {
      yield* Page.resize({ width: 777, height: 555 })
      yield* Page.addInitScript((mine) => Object.assign(globalThis, { mine }), "ran")
      yield* Page.send("Emulation.setTimezoneOverride", { timezoneId: "Asia/Tokyo" })
    })
    const kinds = ["a link", "a script", "a link that keeps its opener"]
    return yield* Effect.gen(function*() {
      yield* Page.goto("https://tabs.example")
      const seen = yield* Effect.forEach(
        kinds,
        (name) => Page.title.pipe(Effect.provide(Page.layerOpenedBy(Page.click(Locator.text(name))))),
        { concurrency: 1 }
      )
      const own = yield* Effect.andThen(Page.goto("https://tabs.example/new"), Page.title).pipe(
        Effect.provide(Page.layer)
      )
      return is([...seen, own], Array(4).fill("ran 777 Asia/Tokyo"))
    }).pipe(Browser.onPage(setup))
  }),
  "a setup that needs the page to run": Effect.gen(function*() {
    yield* Page.goto("https://tabs.example")
    const text = yield* Page.text.pipe(Effect.provide(Page.layerOpenedBy(Page.click(Locator.text("a link")))))
    return is(text, "New tab")
  }).pipe(Browser.onPage(Effect.asVoid(Page.title))),
  "a setup that fails": Effect.gen(function*() {
    const error = yield* Effect.never.pipe(
      Browser.onPage(Effect.fail("no" as const)),
      Effect.flip,
      Effect.timeout("20 seconds")
    )
    return is(error, "no")
  }),
  "two tabs at once, and one found again": Effect.gen(function*() {
    const texts = yield* Effect.forEach(
      ["https://news.example", "https://shop.example/terms"],
      (url) => Page.goto(url).pipe(Effect.andThen(Page.title), Effect.provide(Page.layer)),
      { concurrency: 2 }
    )
    yield* Page.goto("https://docs.example")
    const { id } = yield* Page.Page
    const again = yield* Page.title.pipe(Effect.provide(Page.layerId(id)))
    return is([texts, again, (yield* Browser.pages).length], [["News", "Terms"], "Report", 1])
  }),
  "13 live pictures": Effect.gen(function*() {
    let count = 0
    yield* Page.goto("https://coin.example").pipe(Effect.provideService(Page.Ready, Effect.void))
    yield* P.live((jpeg) =>
      Effect.sync(() => {
        if (jpeg[0] === 0xff && jpeg[1] === 0xd8) count++
      })
    ).pipe(Effect.timeoutOption("1500 millis"))
    return count >= 3 ? undefined : `${count} pictures`
  }),
  // Node's own WebSocket ends a connection at a message of over 4 MB that was compressed.
  "five megabytes at once": Effect.gen(function*() {
    const long = Page.evaluate(Schema.String, () => "ab".repeat(2.5e6)).pipe(Effect.map((text) => text.length))
    const { layer, own } = yield* attached
    const both = Effect.all([long, Effect.provide(long, own)], { concurrency: 1 })
    return is(yield* Effect.provide(both, layer), [5e6, 5e6])
  })
}

await runAll(checks)
