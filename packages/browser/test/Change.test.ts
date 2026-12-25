/** Change: what an act changed, and which act a change followed. */
import { assert, it } from "@effect/vitest"
import * as Change from "effect-browser/Change"
import * as Locator from "effect-browser/Locator"
import * as Page from "effect-browser/Page"
import * as TestBrowser from "effect-browser/TestBrowser"
import * as Array from "effect/Array"
import * as DateTime from "effect/DateTime"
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

it.effect("tells what a field holds apart from whether it is open", () =>
  Effect.gen(function*() {
    yield* Page.goto("https://city.example")
    const opens = (value: string, open: string) =>
      Page.evaluate(
        Schema.Void,
        (value, open) => {
          const field = document.querySelector("input")
          if (field) field.value = value
          field?.setAttribute("aria-expanded", open)
        },
        value,
        open
      )
    assert.strictEqual(
      Change.format(yield* Change.during(opens("Oslo", "true"))),
      `"City" changed from "" to "Oslo"\n"City" changed from "expanded false" to "expanded true"`
    )
    const seen = Effect.andThen(opens("Bergen", "false"), opens("Bergen", "true"))
    assert.strictEqual(Change.format(yield* Change.during(seen)), `"City" changed from "Oslo" to "Bergen"`)
  }).pipe(Effect.provide(TestBrowser.layer({
    "https://city.example": `<label>City <input role="combobox" aria-expanded="false"></label>`
  }))))

it.effect("follows the page no longer once the effect has failed", () =>
  Effect.gen(function*() {
    yield* Page.goto("https://form.example")
    let following = 0
    const outlines = (page: Page.Page["Service"]) =>
      Stream.suspend(() => {
        following++
        return page.outlines
      }).pipe(Stream.ensuring(Effect.sync(() => {
        following--
      })))
    const failed = yield* Effect.fail("no").pipe(
      Change.during,
      Effect.flip,
      Effect.updateService(Page.Page, (page) => ({ ...page, outlines: outlines(page) }))
    )
    assert.deepStrictEqual([failed, following], ["no", 0])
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

it.effect("tells what came and went before the page was read again, but not each drawing of the same", () =>
  Effect.gen(function*() {
    yield* Page.goto("https://brief.example")
    const seen: Array<ReadonlyArray<string | undefined>> = []
    yield* Page.changes.pipe(
      Stream.runForEach(({ after, before, kind }) => Effect.sync(() => seen.push([kind, before, after]))),
      Effect.forkScoped({ startImmediately: true })
    )
    yield* Effect.yieldNow
    yield* Page.evaluate(Schema.Void, () => {
      const [list, line, folded] = document.querySelectorAll<HTMLElement>("ul, p, div")
      const notice = Object.assign(document.createElement("div"), { textContent: "Saved" })
      document.body.append(notice)
      if (line) line.textContent = "Sent"
      if (folded) folded.hidden = false
      const draw = (time: string) => () => {
        if (list) list.innerHTML = `<li>${time}</li>`
      }
      // Each step begins once the page's observers have heard of the one before.
      return Promise.resolve().then(() => {
        notice.remove()
        if (line) line.textContent = ""
        if (folded) folded.hidden = true
      }).then(draw("12:01")).then(draw("12:02")).then(draw("12:03"))
    })
    yield* Effect.repeat(Effect.yieldNow, { times: 20 })
    assert.deepStrictEqual(seen, [
      ["changed", "12:00", "12:03"],
      ["appeared", undefined, "Saved"],
      ["went", "Saved", undefined],
      ["changed", "", "Sent"],
      ["changed", "Sent", ""],
      ["appeared", undefined, "Folded"],
      ["went", "Folded", undefined]
    ])
  }).pipe(
    Effect.scoped,
    Effect.provide(TestBrowser.layer({
      "https://brief.example": `<ul><li>12:00</li></ul><p></p><div hidden>Folded</div>`
    }))
  ))

it.effect("tells nothing of what is written in an editor for a secret, line by line as it may be", () =>
  Effect.gen(function*() {
    yield* Page.goto("https://seed.example")
    const seen: Array<string> = []
    yield* Page.changes.pipe(
      Stream.runForEach((change) => Effect.sync(() => seen.push(Change.format([change])))),
      Effect.forkScoped({ startImmediately: true })
    )
    yield* Effect.yieldNow
    yield* Page.evaluate(Schema.Void, () => {
      const [secret, plain] = document.querySelectorAll("[contenteditable]")
      for (const editor of [secret, plain]) {
        editor?.insertAdjacentHTML("beforeend", `<p>${editor.getAttribute("aria-label")} words</p>`)
      }
    })
    yield* Effect.repeat(Effect.yieldNow, { times: 20 })
    const said = Array.join(seen, "\n")
    assert.include(said, "Notes words")
    assert.notInclude(said, "Seed words")
  }).pipe(
    Effect.scoped,
    Effect.provide(TestBrowser.layer({
      "https://seed.example": `<div contenteditable autocomplete="one-time-code" aria-label="Seed"></div>
        <div contenteditable aria-label="Notes"></div>`
    }))
  ))

it.effect("tells times that never go back, though the computer's clock does", () =>
  Effect.gen(function*() {
    const times: Array<number> = []
    yield* Page.events.pipe(
      Stream.runForEach(({ at }) => Effect.sync(() => times.push(DateTime.toEpochMillis(at)))),
      Effect.forkScoped({ startImmediately: true })
    )
    yield* Effect.yieldNow
    yield* TestClock.setTime(10_000)
    yield* Page.goto("https://form.example")
    yield* TestClock.setTime(4000)
    yield* Page.fill(name, "Ada")
    yield* TestClock.setTime(5000)
    const { shownAt } = yield* Page.screenshot
    yield* Effect.repeat(Effect.yieldNow, { times: 20 })
    assert.deepStrictEqual(Array.dedupeAdjacent([...times, DateTime.toEpochMillis(shownAt)]), [10_000, 11_000])
  }).pipe(Effect.scoped, Effect.provide(site)))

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
