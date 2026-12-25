/** Change: what an act changed, and which act a change followed. */
import { assert, it } from "@effect/vitest"
import * as Change from "effect-browser/Change"
import * as Locator from "effect-browser/Locator"
import * as Page from "effect-browser/Page"
import * as TestBrowser from "effect-browser/TestBrowser"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as TestClock from "effect/testing/TestClock"

const site = TestBrowser.layer({
  "https://form.example": `<label>Name <input value="old"></label><p id="note">Not saved</p>`
})
const name = Locator.label("Name")
const feed = TestBrowser.layer({ "https://feed.example": `<ul></ul><button>Add</button>` })

it.effect("tells the net of what an effect changed", () =>
  Effect.gen(function*() {
    yield* Page.goto("https://form.example")
    const twice = Effect.andThen(Page.fill(name, "Ada"), Page.fill(name, "Eve"))
    const there = Effect.andThen(Page.fill(name, "Ada"), Page.fill(name, "old"))
    assert.strictEqual(Change.format(yield* Change.during(twice)), `"Name" changed from "old" to "Eve"`)
    yield* Page.fill(name, "old")
    assert.deepStrictEqual(yield* Change.during(there), [])
  }).pipe(Effect.provide(site)))

it.effect("tells each change as it comes, with the act it followed", () =>
  Effect.gen(function*() {
    yield* Page.goto("https://form.example")
    const seen = yield* Page.changes.pipe(
      Stream.take(2),
      Stream.runCollect,
      Effect.forkChild({ startImmediately: true })
    )
    yield* Effect.yieldNow
    yield* Page.fill(name, "Ada")
    yield* Page.evaluate(Schema.Void, () => {
      document.querySelector("#note")?.remove()
    })
    assert.strictEqual(
      Change.format(yield* Fiber.join(seen)),
      `"Name" changed from "old" to "Ada", after fill "Name" with "Ada"\n"Not saved" went, after fill "Name" with "Ada"`
    )
  }).pipe(Effect.provide(site)))

it.effect("puts down to an act what a page once filled in, but not what goes on by itself", () =>
  Effect.gen(function*() {
    yield* Page.goto("https://feed.example")
    const seen: Array<string> = []
    yield* Page.changes.pipe(
      Stream.runForEach(({ after, followed }) => Effect.sync(() => seen.push(`${after}${followed ? "!" : ""}`))),
      Effect.forkScoped({ startImmediately: true })
    )
    const comes = (text: string) =>
      Page.evaluate(
        Schema.Void,
        (text) => {
          document.querySelector("ul")?.append(Object.assign(document.createElement("li"), { textContent: text }))
        },
        text
      ).pipe(Effect.andThen(TestClock.adjust("1 second")))
    const add = Page.click(Locator.text("Add"))
    yield* TestClock.adjust("4 seconds")
    yield* comes("once")
    yield* Effect.andThen(add, comes("first"))
    yield* TestClock.adjust("12 seconds")
    yield* Effect.andThen(comes("a"), comes("b"))
    yield* Effect.andThen(add, comes("c"))
    yield* TestClock.adjust("12 seconds")
    yield* Effect.andThen(add, comes("second"))
    assert.deepStrictEqual(seen, ["once", "first!", "a", "b", "c", "second!"])
  }).pipe(Effect.scoped, Effect.provide(feed)))
