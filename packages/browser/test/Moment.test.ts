/** Moment: a stretch of a page's life is told whole, even where Chrome had no picture of its end. */
import { assert, it } from "@effect/vitest"
import * as Change from "effect-browser/Change"
import * as Locator from "effect-browser/Locator"
import * as Moment from "effect-browser/Moment"
import * as Page from "effect-browser/Page"
import * as PageError from "effect-browser/PageError"
import * as TestBrowser from "effect-browser/TestBrowser"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Stream from "effect/Stream"
import * as TestClock from "effect/testing/TestClock"

const site = TestBrowser.layer({ "https://form.example": `<label>Name <input value="old"></label>` })
const name = Locator.label("Name")
const without = new PageError.PageError({
  tried: "take a screenshot",
  reason: new PageError.CommandFailed({ method: "Page.captureScreenshot", message: "Unable to capture screenshot" }),
  reachedPage: false
})

it.effect("tells in the next moment what one without a picture couldn't", () =>
  Effect.gen(function*() {
    yield* Page.goto("https://form.example")
    let left = 1
    const seen = yield* Moment.every("1 second").pipe(
      Stream.take(1),
      Stream.runCollect,
      Effect.updateService(Page.Page, (page) => ({
        ...page,
        screenshot: (...asked) => Effect.suspend(() => left-- > 0 ? Effect.fail(without) : page.screenshot(...asked))
      })),
      Effect.forkChild({ startImmediately: true })
    )
    yield* Effect.forEach(
      ["Ada", "Eve"],
      (text) => Effect.andThen(Page.fill(name, text), TestClock.adjust("1 second")),
      { concurrency: 1 }
    )
    const told = Array.map(yield* Fiber.join(seen), ({ changes }) => Change.format(changes))
    assert.deepStrictEqual(told, [`"Name" changed from "old" to "Eve", in 2 steps, after fill "Name" with "Eve"`])
  }).pipe(Effect.provide(site)))
