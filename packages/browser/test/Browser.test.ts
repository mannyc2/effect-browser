/** Browser: what goes for every tab while a program runs. */
import { assert, describe, it } from "@effect/vitest"
import * as Browser from "effect-browser/Browser"
import * as Locator from "effect-browser/Locator"
import * as Page from "effect-browser/Page"
import * as TestBrowser from "effect-browser/TestBrowser"
import * as Effect from "effect/Effect"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Ref from "effect/Ref"
import * as Stream from "effect/Stream"
import * as String from "effect/String"

const site = TestBrowser.layer({
  "https://a.example": `<title>A</title><a href="/b" target="_blank">New</a>`,
  "https://a.example/b": `<title>B</title>`
})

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
