/** Browser: what goes for every tab while a program runs. */
import { assert, describe, it } from "@effect/vitest"
import * as Browser from "effect-browser/Browser"
import * as Locator from "effect-browser/Locator"
import * as Page from "effect-browser/Page"
import { BrowserLost } from "effect-browser/PageError"
import * as TestBrowser from "effect-browser/TestBrowser"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import * as Ref from "effect/Ref"
import * as Stream from "effect/Stream"
import * as String from "effect/String"

const site = TestBrowser.layer({
  "https://a.example": `<title>A</title><a href="/b" target="_blank">New</a>`,
  "https://a.example/b": `<title>B</title>`
})

it.effect("two links followed at once give each its own tab", () =>
  Effect.gen(function*() {
    yield* Page.goto("https://a.example/two")
    const titles = yield* Effect.forEach(["One", "Other"], (name) =>
      Page.title.pipe(
        // The second begins before the first one has clicked.
        Effect.provide(Page.layerOpenedBy(Effect.andThen(Effect.yieldNow, Page.click(Locator.text(name)))))
      ), { concurrency: 2 })
    assert.deepStrictEqual([titles, (yield* Browser.pages).length], [["One", "Other"], 1])
  }).pipe(Effect.provide(TestBrowser.layer({
    "https://a.example/two": `<a href="/one" target="_blank">One</a> <a href="/other" target="_blank">Other</a>`,
    "https://a.example/one": "<title>One</title>",
    "https://a.example/other": "<title>Other</title>"
  }))))

it.effect("a kept browser that is lost isn't handed out again", () =>
  Effect.gen(function*() {
    const losses: Array<Deferred.Deferred<BrowserLost>> = []
    const mortal = Layer.effect(
      Browser.Browser,
      Effect.gen(function*() {
        const lost = yield* Deferred.make<BrowserLost>()
        losses.push(lost)
        return Browser.Browser.of({ ...(yield* Browser.Browser), lost: Deferred.await(lost) })
      })
    ).pipe(Layer.provide(site))
    const browsers = yield* Browser.keep(mortal)
    /** Which browser it got, once that is lost. */
    const used = Effect.suspend(() => Effect.as(Browser.lost, losses.length)).pipe(Effect.provide(browsers.get))
    const both = yield* Effect.forkChild(Effect.all([used, used], { concurrency: 1 }), { startImmediately: true })
    for (const nth of [0, 1]) {
      yield* Effect.repeat(Effect.yieldNow, { times: 50 })
      const lost = losses[nth]
      if (lost) yield* Deferred.succeed(lost, new BrowserLost({ cause: "gone" }))
    }
    assert.deepStrictEqual(yield* Effect.timeout(Fiber.join(both), "1 second"), [1, 2])
  }).pipe(Effect.scoped))

describe("onPage", () => {
  it.effect("sets up the tabs that are open, and each new one", () =>
    Effect.gen(function*() {
      const seen: Array<string> = []
      const setup = Effect.map(Page.Page, ({ opener }) => seen.push(opener === undefined ? "first" : "opened"))
      yield* Effect.gen(function*() {
        yield* Page.goto("https://a.example")
        yield* Page.title.pipe(Effect.provide(Page.layerOpenedBy(Page.click(Locator.text("New")))))
      }).pipe(Browser.onPage(setup))
      yield* Page.title.pipe(Effect.provide(Page.layer))
      assert.deepStrictEqual(seen, ["first", "opened"])
    }).pipe(Effect.provide(site)))

  it.effect("fails the program where a setup fails", () =>
    Effect.gen(function*() {
      assert.strictEqual(yield* Effect.flip(Browser.onPage(Effect.never, Effect.fail("no"))), "no")
    }).pipe(Effect.provide(site)))
})

describe("onRequest", () => {
  it.effect("answers with a response, a router, or not at all", () =>
    Effect.gen(function*() {
      const titleOf = (url: string) => Effect.andThen(Page.goto(url), Page.title)
      const html = (title: string) => HttpServerResponse.html(`<title>${title}</title>`)
      const made = yield* Browser.onRequest(titleOf("https://other.example/"), "https://other.example/*", html("Made"))
      const app = yield* HttpRouter.toHttpEffect(HttpRouter.add("GET", "/item/:id", html("An item")))
      const routed = yield* titleOf("https://a.example/item/3").pipe(Browser.onRequest("https://a.example/*", app))
      const passed = yield* titleOf("https://a.example/b").pipe(Browser.onRequest("https://a.example/*", app))
      assert.deepStrictEqual([made, routed, passed], ["Made", "An item", "B"])
      const blocked = yield* titleOf("https://a.example").pipe(Browser.onRequest("*", Browser.block), Effect.flip)
      const broken = yield* titleOf("https://a.example").pipe(
        Browser.onRequest("*", () => Effect.fail("the rule's own")),
        Effect.flip
      )
      assert.deepStrictEqual([blocked.reason._tag, broken.reason._tag], ["NotLoaded", "NotLoaded"])
      assert.strictEqual(yield* titleOf("https://a.example"), "A")
    }).pipe(Effect.scoped, Effect.provide(site)))

  it.effect("knows a site without its slash, and a path at any site", () =>
    Effect.gen(function*() {
      const titleOf = (url: string) => Effect.andThen(Page.goto(url), Page.title)
      const html = (title: string) => HttpServerResponse.html(`<title>${title}</title>`)
      const titles = yield* Effect.all([titleOf("https://a.example"), titleOf("https://b.example/api/1?a")], {
        concurrency: 1
      }).pipe(Browser.onRequest("https://a.example", html("Site")), Browser.onRequest("/api/*", html("Path")))
      assert.deepStrictEqual(titles, ["Site", "Path"])
    }).pipe(Effect.provide(site)))

  it.effect("asks the innermost rule first, and the next one where it passes", () =>
    Effect.gen(function*() {
      const html = (title: string) => HttpServerResponse.html(`<title>${title}</title>`)
      const titles = Effect.forEach(["https://a.example/x", "https://a.example/y"], (url) =>
        Effect.andThen(Page.goto(url), Page.title), { concurrency: 1 })
      const inner: Browser.Answer = ({ url }) =>
        String.endsWith(url, "x") ? Effect.succeed(html("Inner")) : Browser.pass
      const seen = yield* titles.pipe(Browser.onRequest("*", inner), Browser.onRequest("*", html("Outer")))
      assert.deepStrictEqual(seen, ["Inner", "Outer"])
    }).pipe(Effect.provide(site)))

  it.effect("answers for an address with a user and a password in it", () =>
    Effect.gen(function*() {
      const answer: Browser.Answer = ({ url }) => Effect.succeed(HttpServerResponse.html(`<title>${url}</title>`))
      const title = Effect.andThen(Page.goto("https://ada:secret@a.example/"), Page.title)
      assert.strictEqual(yield* title.pipe(Browser.onRequest("*", answer)), "https://ada:secret@a.example/")
    }).pipe(Effect.provide(site)))

  it.effect("blocks a request that has no answer yet as the program ends", () =>
    Effect.gen(function*() {
      const asked = yield* Deferred.make<void>()
      const thinks = Effect.andThen(Deferred.succeed(asked, undefined), Effect.never)
      const loading = yield* Effect.gen(function*() {
        const loading = yield* Effect.forkChild(Effect.flip(Page.goto("https://a.example")))
        yield* Deferred.await(asked)
        return loading
      }).pipe(Browser.onRequest("*", thinks))
      const { reason } = yield* Fiber.join(loading)
      assert.strictEqual(reason._tag, "NotLoaded")
    }).pipe(Effect.provide(site)))

  it.effect("keeps what an answer opened until the page has read it", () =>
    Effect.gen(function*() {
      const open = yield* Ref.make(false)
      const file = Effect.acquireRelease(Ref.set(open, true), () => Ref.set(open, false))
      const body = Stream.fromEffect(Effect.map(Ref.get(open), (open) => `<title>${open ? "Open" : "Closed"}</title>`))
      const answer = Effect.as(file, HttpServerResponse.stream(Stream.encodeText(body), { contentType: "text/html" }))
      yield* Page.goto("https://a.example").pipe(Browser.onRequest("*", answer))
      assert.deepStrictEqual([yield* Page.title, yield* Ref.get(open)], ["Open", false])
    }).pipe(Effect.provide(site)))
})
