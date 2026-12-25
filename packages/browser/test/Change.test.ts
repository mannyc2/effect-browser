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

const site = TestBrowser.layer({
  "https://form.example": `<label>Name <input value="old"></label><p id="note">Not saved</p>`
})
const name = Locator.label("Name")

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
