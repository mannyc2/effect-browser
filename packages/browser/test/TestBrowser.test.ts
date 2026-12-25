/** TestBrowser: it ends as Chrome does, or says what it can't do. */
import { assert, describe, it } from "@effect/vitest"
import * as Browser from "effect-browser/Browser"
import * as Locator from "effect-browser/Locator"
import * as Outline from "effect-browser/Outline"
import * as Page from "effect-browser/Page"
import type * as PageError from "effect-browser/PageError"
import * as TestBrowser from "effect-browser/TestBrowser"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { alike } from "./alike.ts"

describe("as in Chrome,", () => {
  for (const [name, { program, wanted }] of Record.toEntries(alike)) {
    it.effect(name, () =>
      Effect.gen(function*() {
        assert.deepStrictEqual(yield* program, wanted)
      }).pipe(Effect.provide(TestBrowser.layer({}))))
  }
})

const site = TestBrowser.layer({
  "https://a.example": `<title>A</title><label>Name <input value="Ada Lovelace"></label>
    <label>City <select><option>Oslo</option><option>Rome</option></select></label>
    <label>Many <select multiple><option selected>One</option><option>Two</option></select></label>
    <label>Day <input type="date"></label>
    <form action="/sent" method="post" enctype="multipart/form-data"><input name="q"><button>Upload</button></form>
    <a href="javascript:void 0">Script</a> <a href="/b" target="help">Help</a>`,
  "https://a.example/b": `<title>B</title><p>Two</p>`
})
const messages = <A, E extends { readonly message: string }, R>(all: ReadonlyArray<Effect.Effect<A, E, R>>) =>
  Effect.forEach(all, (act) => Effect.map(Effect.flip(act), ({ message }) => message), { concurrency: 1 })

it.effect("says what it can't do as Chrome does", () =>
  Effect.gen(function*() {
    yield* Page.goto("https://a.example")
    const name = Locator.label("Name")
    const press = (on: string, keys: string) => Effect.andThen(Page.click(Locator.label(on)), Page.press(keys))
    const key = "a test browser can't do what this key does there"
    const seen = yield* messages([
      press("Name", "Control+V"),
      press("Name", "Home"),
      press("City", "ArrowDown"),
      Effect.andThen(Page.click(Locator.label("Day")), Page.type("2")),
      Page.click(name, { count: 2 }),
      Page.click(Locator.text("Upload"))
    ])
    assert.deepStrictEqual(seen, [
      `Couldn't press Control+V: ${key}`,
      `Couldn't press Home: ${key}`,
      `Couldn't press ArrowDown: ${key}`,
      `Couldn't type "2": a test browser can't type into a field of this kind`,
      `Couldn't double-click "Name": a test browser can't tell what so many clicks select there`,
      `Couldn't click "Upload": a test browser can't send a form as multipart/form-data`
    ])
    // What Chrome does nothing about is no failure.
    yield* press("Name", "Control+S")
    yield* Page.click(Locator.text("Script"))
    assert.deepStrictEqual([yield* Page.title, yield* Page.textOf(name)], ["A", "Ada Lovelace"])
  }).pipe(Effect.provide(site)))

it.effect("shows of a closed list only the choice, and names the other kind a list", () =>
  Effect.gen(function*() {
    yield* Page.goto("https://a.example")
    const text = yield* Page.text
    assert.include(text, "Oslo")
    assert.notInclude(text, "Rome")
    assert.include(Outline.format(yield* Page.outline), `listbox "Many"`)
  }).pipe(Effect.provide(site)))

it.effect("goes where a script presses a link, and to a new tab for a window with a name", () =>
  Effect.gen(function*() {
    yield* Page.goto("https://a.example")
    const help = Page.title.pipe(Effect.provide(Page.layerOpenedBy(Page.click(Locator.text("Help")))))
    assert.deepStrictEqual([yield* help, yield* Page.title], ["B", "A"])
    yield* Page.evaluate(Schema.Void, () => {
      const link = document.querySelector<HTMLAnchorElement>("a[target]")
      link?.removeAttribute("target")
      link?.click()
    })
    assert.strictEqual(yield* Page.title, "B")
  }).pipe(Effect.provide(site)))

it.effect("posts again when it loads a page anew, and asks without the fragment", () =>
  Effect.gen(function*() {
    const asked: Array<string> = []
    const form = `<form action="/sent#end" method="post"><button name="do" value="pay">Pay</button></form>`
    yield* Effect.gen(function*() {
      yield* Page.goto("https://form.example")
      yield* Page.click(Locator.text("Pay"))
      yield* Page.reload
      yield* Page.back
    }).pipe(Browser.onRequest("https://form.example/*", (request) =>
      Effect.map(request.text, (body) => {
        asked.push(`${request.method} ${request.url} ${body}`)
        return HttpServerResponse.html(form)
      })))
    const [first, sent] = ["GET https://form.example/ ", "POST https://form.example/sent do=pay"]
    assert.deepStrictEqual(asked, [first, sent, sent, first])
  }).pipe(Effect.provide(site)))

it.effect("answers what a script asks for by the rules or the site, and never by a network", () =>
  Effect.gen(function*() {
    yield* Page.goto("https://a.example")
    const ask = (url: string, method: string, body: string | null) =>
      Page.evaluate(
        Schema.String,
        (url, method, body) => fetch(url, { method, body }).then((answer) => answer.text(), String),
        url,
        method,
        body
      )
    const [made, page, blocked] = yield* Effect.all(
      [ask("/api", "POST", "Ada"), ask("/b", "GET", null), ask("/blocked", "GET", null)],
      { concurrency: 1 }
    ).pipe(
      Browser.onRequest("*/blocked", Browser.block),
      Browser.onRequest("*/api", (request) =>
        Effect.map(request.text, (body) => HttpServerResponse.text(`${request.method} ${body}`)))
    )
    assert.deepStrictEqual([made, page], ["POST Ada", "<title>B</title><p>Two</p>"])
    assert.include(blocked, "https://a.example/blocked didn't load: a rule blocks it.")
  }).pipe(Effect.provide(site)))

it.effect("reads the last of several visits at once on one page, as Chrome does, and each on a page of its own", () =>
  Effect.gen(function*() {
    const visits = Array.map(["https://a.example", "https://a.example/b"], (url) =>
      Effect.andThen(Page.goto(url), Page.title))
    const apart = Array.map(visits, (visit) => Effect.provide(visit, Page.layer))
    assert.deepStrictEqual(yield* Effect.all(visits, { concurrency: 2 }), ["B", "B"])
    assert.deepStrictEqual(yield* Effect.all(apart, { concurrency: 2 }), ["A", "B"])
  }).pipe(Effect.provide(site)))

it.effect("fails at once where something isn't there, though the clock stands still", () =>
  Effect.gen(function*() {
    yield* Page.goto("https://a.example")
    const none = Locator.label("Nam")
    const inTab = Page.title.pipe(Effect.provide(Page.layerOpenedBy(Page.click(Locator.label("Name")))))
    const seen = yield* messages<unknown, PageError.PageError, Page.Page | Browser.Browser>([
      Page.textOf(none),
      Page.check(none),
      Page.screenshotOf(none),
      inTab
    ])
    assert.match(seen[0] ?? "", /^Couldn't read it: nothing matches label "Nam"\. The nearest: .*textbox "Name"/)
    assert.match(seen[1] ?? "", /^Couldn't find it: nothing matches label "Nam"/)
    assert.match(seen[2] ?? "", /^Couldn't picture it: nothing matches label "Nam"/)
    assert.strictEqual(seen[3], "Couldn't follow it to a new tab: nothing matches a new tab.")
  }).pipe(Effect.provide(site)))

it.effect("reads again only what has changed, so that a stream of an address can be given up", () =>
  Effect.gen(function*() {
    yield* Page.goto("https://a.example")
    let reads = 0
    const title = Effect.tap(Page.title, () => ++reads > 100 ? Effect.die("It goes round in circles.") : Effect.void)
    const waiting = yield* Page.follow(title).pipe(
      Stream.takeUntil((title) => title === "B"),
      Stream.runCollect,
      Effect.forkChild({ startImmediately: true })
    )
    yield* Effect.repeat(Effect.yieldNow, { times: 100 })
    yield* Page.goto("https://a.example/b")
    assert.deepStrictEqual(yield* Fiber.join(waiting), ["A", "B"])
  }).pipe(Effect.provide(site)))

it.effect("says that it can't follow a redirect", () =>
  Effect.gen(function*() {
    const { message } = yield* Effect.flip(Page.goto("https://a.example/old"))
    assert.strictEqual(
      message,
      "Couldn't go to https://a.example/old: https://a.example/old didn't load: a test browser can't follow a redirect."
    )
  }).pipe(Browser.onRequest("*/old", HttpServerResponse.redirect("/b")), Effect.provide(site)))

it.effect("ends what follows a tab once that is closed, which it may be already", () =>
  Effect.gen(function*() {
    const seen = yield* Effect.gen(function*() {
      yield* Page.goto("https://a.example")
      const following = yield* Effect.forEach(
        [Stream.runDrain(Page.changes), Stream.runDrain(Page.screencast), Stream.runDrain(Page.follow(Page.text))],
        (all) => Effect.forkChild(Effect.flip(all), { startImmediately: true }),
        { concurrency: 1 }
      )
      yield* Effect.yieldNow
      yield* Page.close
      yield* Page.close
      return Array.map(yield* Fiber.joinAll(following), ({ message }) => message)
    }).pipe(Effect.provide(Page.layer))
    assert.deepStrictEqual(seen, [
      "Couldn't follow the changes: the tab was closed.",
      "Couldn't follow the picture: the tab was closed.",
      "Couldn't read the page: the tab was closed."
    ])
  }).pipe(Effect.provide(site)))
