/** Page: going places, input of every kind, reading, and what its failures say. */
import { assert, describe, it } from "@effect/vitest"
import * as Browser from "effect-browser/Browser"
import * as Locator from "effect-browser/Locator"
import * as Outline from "effect-browser/Outline"
import * as Page from "effect-browser/Page"
import { NotUsable } from "effect-browser/PageError"
import * as TestBrowser from "effect-browser/TestBrowser"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import { flow } from "effect/Function"
import * as Layer from "effect/Layer"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"

const news = TestBrowser.layer({
  "https://news.example": `<title>News</title>
    <form action="/results" role="search"><label>Search <input name="q"></label><button>Go</button></form>
    <p hidden>secret</p><a href="/terms" target="_blank">Terms</a> <a href="/nowhere">Nowhere</a>`,
  "https://news.example/results":
    `<title>Results</title><h1>3 results</h1><ul><li>One</li><li>Two</li><li>Three</li></ul>
    <table><tr><th>City</th><th>Degrees</th></tr><tr><td>Oslo</td><td>4</td></tr></table>`,
  "https://news.example/terms": `<title>Terms</title><p>Be nice.</p>`
})
const search = Effect.gen(function*() {
  yield* Page.goto("https://news.example")
  yield* Page.fill(Locator.label("Search"), "effect")
  yield* Page.press("Enter")
  yield* Page.waitFor(Locator.role("heading", { name: /results/ }))
})

describe("going places", () => {
  it.effect("searches, and reads what came of it", () =>
    Effect.gen(function*() {
      yield* search
      assert.deepStrictEqual(yield* TestBrowser.acts, [
        "go to https://news.example",
        `fill "Search" with "effect"`,
        "press Enter"
      ])
      assert.strictEqual(yield* Page.url, "https://news.example/results?q=effect")
      const outline = yield* Page.outline
      const lines = ["# 3 results", "- One", "- Two", "- Three", "City | Degrees", "Oslo | 4"]
      assert.strictEqual(
        Outline.format(outline),
        Array.join(["Results (https://news.example/results?q=effect)", ...lines], "\n")
      )
      const list = Outline.text(Outline.only(outline, Locator.role("listitem")))
      const rest = Outline.text(Outline.without(outline, Locator.role("list")))
      assert.deepStrictEqual([list, rest], ["One\nTwo\nThree", "3 results\nCity\tDegrees\nOslo\t4"])
    }).pipe(Effect.provide(news)))

  it.effect("goes back, follows a link to its tab, and says what isn't there", () =>
    Effect.gen(function*() {
      yield* search
      yield* Page.back
      assert.strictEqual(yield* Page.title, "News")
      assert.notInclude(yield* Page.text, "secret")
      const link = Page.click(Locator.role("link", { name: "Terms" }))
      const terms = yield* Page.text.pipe(Effect.provide(Page.layerOpenedBy(link)))
      assert.deepStrictEqual([terms, (yield* Browser.pages).length], ["Be nice.", 1])
      const failures = yield* Effect.forEach(
        [
          Page.click(Locator.text("Nowhere")),
          Page.click(Locator.role("button", { name: "Goo" })),
          Effect.andThen(Page.back, Page.back)
        ],
        flow(Effect.flip, Effect.map(({ message }) => message)),
        { concurrency: 1 }
      )
      assert.deepStrictEqual(failures, [
        `Couldn't click "Nowhere": https://news.example/nowhere didn't load: the test has no page there.`,
        `Couldn't click role "button", name "Goo": nothing matches role "button", name "Goo". The nearest: button "Go".`,
        `Couldn't go back: the page before this one didn't load: there is none.`
      ])
    }).pipe(Effect.provide(news)))

  it.effect("tells what happens in a tab until that is closed", () =>
    Effect.gen(function*() {
      const context = yield* Layer.build(Page.layer)
      const told = yield* Effect.forkChild(
        Stream.runCollect(Stream.map(Page.events, ({ _tag }) => _tag)).pipe(Effect.provideContext(context)),
        { startImmediately: true }
      )
      yield* Effect.andThen(Page.goto("https://news.example"), Page.close).pipe(Effect.provideContext(context))
      const all = yield* Fiber.join(told)
      assert.deepStrictEqual([Array.contains(all, "Loaded"), Array.takeRight(all, 1)], [true, ["Closed"]])
    }).pipe(Effect.scoped, Effect.provide(news)))

  it.effect("finds a tab again by its id, until it is closed", () =>
    Effect.gen(function*() {
      const id = yield* Effect.gen(function*() {
        yield* Page.goto("https://news.example/terms")
        const { id } = yield* Page.Page
        assert.strictEqual(yield* Page.title.pipe(Effect.provide(Page.layerId(id))), "Terms")
        return id
      }).pipe(Effect.provide(Page.layer))
      const { reason } = yield* Effect.flip(Page.title.pipe(Effect.provide(Page.layerId(id))))
      assert.strictEqual(reason._tag, "PageGone")
    }).pipe(Effect.provide(news)))
})

const form = TestBrowser.layer({
  "https://form.example": `<form><label>Name <input value="old"></label><label>Pin <input type="password"></label>
    <label>Country <select><option>Sweden</option><option>Norway</option></select></label>
    <label><input type="checkbox"> Agree</label><div contenteditable aria-label="Notes">old</div>
    <label>Off <input disabled></label><label>Fixed <input value="as is" readonly></label>
    <button type="button">Plain</button></form>`
})
const folded = TestBrowser.layer({
  "https://folded.example": `<p style="opacity:0">clear notice <button>Hover</button></p>
    <details><summary>More</summary><p>folded words</p></details><details open><summary>Less</summary><p>open words</p></details>
    <label for="q" style="display:none">Query</label><input id="q" placeholder="Type here">
    <span id="del" style="display:none">Delete</span><b id="ada">Ada</b><button aria-labelledby="del ada">x</button>
    <label for="s" style="opacity:0">Size</label><input id="s">
    <div role="textbox" contenteditable autocomplete="one-time-code" aria-label="Seed">twelve words</div>
    <div role="tab" aria-selected="true">Mail <button aria-label="Close mail">x</button></div>
    <div inert><button>Behind</button></div>
    <div aria-disabled="true"><button>Grouped</button></div><div role="switch" aria-checked="true">Wifi</div>
    <ul role="tree"><li role="treeitem">Fruit<ul role="group"><li role="treeitem">Fig</li></ul></li></ul>`
})
const values = Page.evaluate(
  Schema.Array(Schema.Union([Schema.String, Schema.Boolean])),
  () =>
    globalThis.Array.from(document.querySelectorAll("input, select, [contenteditable]"), (field) => {
      if (field instanceof HTMLInputElement) return field.type === "checkbox" ? field.checked : field.value
      return field instanceof HTMLSelectElement ? field.value : field.textContent
    })
)

describe("an outline", () => {
  it.effect("says what a person sees, and names what can be pressed", () =>
    Effect.gen(function*() {
      yield* Page.goto("https://folded.example")
      const outline = yield* Page.outline
      assert.notMatch(Outline.text(outline), /twelve|folded|clear/)
      const said = String.replace(Outline.format(outline), /\be\d+ /g, "")
      assert.deepStrictEqual(Array.drop(String.split(said, "\n"), 1), [
        `[button "Hover"]`,
        `[button "More"]`,
        `[button "Less" (open)]`,
        "open words",
        `[textbox "Query" = ""]`,
        `Ada [button "Delete Ada"]`,
        `[textbox "Size" = ""]`,
        `[textbox "Seed" = "••••"]`,
        `[tab "Mail Close mail" (selected)] [button "Close mail"]`,
        `[button "Behind" (disabled)]`,
        `[button "Grouped" (disabled)]`,
        `[switch "Wifi" ticked]`,
        `[treeitem "Fruit"]`,
        `[treeitem "Fig"]`
      ])
    }).pipe(Effect.provide(folded)))
})

describe("input", () => {
  it.effect("fills fields of every kind, and shows no secret", () =>
    Effect.gen(function*() {
      yield* Page.goto("https://form.example")
      yield* Page.fill(Locator.label("Name"), "Ada")
      yield* Page.type(" L")
      yield* Page.fill(Locator.label("Pin"), Redacted.make("1234"))
      yield* Page.select(Locator.label("Country"), "Norway")
      yield* Page.check(Locator.label("Agree"))
      yield* Page.check(Locator.label("Agree"))
      yield* Page.fill(Locator.label("Notes"), "new")
      assert.deepStrictEqual(yield* values, ["Ada L", "1234", "Norway", true, "new", "", "as is"])
      const words = Outline.format(yield* Page.outline)
      assert.include(words, `textbox "Pin" = "••••"`)
      assert.include(words, `textbox "Fixed" = "as is" (readonly)`)
      assert.notInclude(words, "1234")
    }).pipe(Effect.provide(form)))

  it.effect("puts a secret in no field that anyone can read", () =>
    Effect.gen(function*() {
      yield* Page.goto("https://form.example")
      const secret = Redacted.make("hunter2")
      const acts = [Page.fill(Locator.label("Name"), secret), Page.type(secret)]
      const errors = yield* Effect.forEach(acts, Effect.flip, { concurrency: 1 })
      assert.deepStrictEqual(Array.map(errors, ({ isRetryable, reachedPage }) => [isRetryable, reachedPage]), [
        [false, false],
        [false, false]
      ])
      assert.include(errors[0]?.message, `Couldn't fill "Name" with <redacted>: this field isn't for a secret`)
      assert.strictEqual((yield* values)[0], "old")
      // Some fields are for a password only once they have the cursor.
      yield* Page.evaluate(Schema.Void, () => {
        const [name] = document.querySelectorAll("input")
        name?.addEventListener("focus", () => name.setAttribute("type", "password"))
        name?.blur()
      })
      yield* Page.fill(Locator.label("Name"), secret)
      assert.strictEqual((yield* values)[0], "hunter2")
    }).pipe(Effect.provide(form)))

  it.effect("goes to no point that is no number", () =>
    Effect.gen(function*() {
      yield* Page.goto("https://form.example")
      const nowhere = { x: NaN, y: 1 }
      const acts = [Page.click(nowhere), Page.hover(nowhere), Page.drag(Locator.text("Plain"), nowhere)]
      const errors = yield* Effect.forEach(acts, Effect.flip, { concurrency: 1 })
      for (const { reachedPage, reason } of errors) {
        assert.deepStrictEqual([reason, reachedPage], [
          new NotUsable({ target: "the point NaN, 1", because: "hidden" }),
          false
        ])
      }
    }).pipe(Effect.provide(form)))

  it.effect("fills the field of a label, though parts of the page that know nothing of each other share its id", () =>
    Effect.gen(function*() {
      yield* Page.goto("https://parts.example")
      yield* Page.evaluate(Schema.Void, () => {
        for (const [i, part] of document.querySelectorAll("section").entries()) {
          const [name, type] = [["Email", "email"], ["Password", "password"]][i] ?? []
          part.attachShadow({ mode: "open" }).innerHTML =
            `<label for="field">${name}</label><input id="field" type="${type}">`
        }
      })
      yield* Page.fill(Locator.label("Password"), Redacted.make("hunter2"))
      yield* Page.fill(Locator.label("Email"), "ada@parts.example")
      const words = Outline.format(yield* Page.outline)
      assert.include(words, `textbox "Email" = "ada@parts.example"`)
      assert.include(words, `textbox "Password" = "••••"`)
    }).pipe(Effect.provide(TestBrowser.layer({ "https://parts.example": "<section></section><section></section>" }))))

  it.effect("says why an element can't take it", () =>
    Effect.gen(function*() {
      yield* Page.goto("https://form.example")
      const failures = yield* Effect.forEach(
        [
          Page.fill(Locator.label("Off"), "x"),
          Page.fill(Locator.label("Fixed"), "x"),
          Effect.andThen(Page.click(Locator.label("Fixed")), Page.type("x")),
          Page.fill(Locator.role("button"), "x"),
          Page.check(Locator.label("Name")),
          Page.click(Locator.role("textbox")),
          Page.select(Locator.label("Country"), "Narnia")
        ],
        Effect.flip,
        { concurrency: 1 }
      )
      assert.isTrue(Array.every(failures, ({ reachedPage }) => !reachedPage))
      assert.deepStrictEqual(Array.map(failures, ({ message }) => message), [
        `Couldn't fill "Off" with "x": textbox "Off" is disabled.`,
        `Couldn't fill "Fixed" with "x": textbox "Fixed" is disabled.`,
        `Couldn't type "x": textbox "Fixed" is disabled.`,
        `Couldn't fill "Plain" with "x": button "Plain" is another kind of element.`,
        `Couldn't tick it: textbox "Name" is another kind of element.`,
        `Couldn't click role "textbox": several elements match role "textbox": textbox "Name", textbox "Pin", ` +
        `textbox "Notes", textbox "Off", textbox "Fixed".`,
        `Couldn't select "Narnia" in "Country": nothing matches the option "Narnia". The nearest: Sweden, Norway.`
      ])
    }).pipe(Effect.provide(form)))

  it.effect("presses nothing of a chord with a key that isn't there", () =>
    Effect.gen(function*() {
      yield* Page.goto("https://form.example")
      yield* Page.click(Locator.label("Name")).pipe(Page.holding("Shift"))
      const { message } = yield* Effect.flip(Page.type("x").pipe(Page.holding("Ctrl")))
      assert.strictEqual(message, "Couldn't hold Ctrl: nothing matches the key Ctrl. The nearest: Control.")
      const failures = yield* Effect.forEach(["Ctrl+A", "Return", "enter"], flow(Page.press, Effect.flip), {
        concurrency: 1
      })
      assert.deepStrictEqual(Array.map(failures, ({ message }) => message), [
        `Couldn't press Ctrl+A: nothing matches the key Ctrl. The nearest: Control.`,
        `Couldn't press Return: nothing matches the key Return. The nearest: Enter, Tab, Escape, Backspace, Delete.`,
        `Couldn't press enter: nothing matches the key enter. The nearest: Enter, Escape, End.`
      ])
      assert.strictEqual((yield* values)[0], "old")
      assert.strictEqual((yield* TestBrowser.acts).length, 2)
    }).pipe(Effect.provide(form)))
})

it.effect("says at once that an element is gone", () =>
  Effect.gen(function*() {
    yield* Page.goto("https://news.example/results")
    const first = yield* Page.waitFor(Locator.text("One"))
    yield* Page.evaluate(Schema.Void, () => {
      document.querySelector("li")?.remove()
    })
    // The clock stands still here, so a wait would never end.
    const [read, pictured] = yield* Effect.all([
      Effect.flip(Page.textOf(first)),
      Effect.flip(Page.screenshotOf(first.ref))
    ], { concurrency: 1 }).pipe(Effect.provideService(Page.Patience, "1 minute"))
    assert.match(read.message, /^Couldn't read it: nothing matches listitem "One" \(e\d+\)\.$/)
    assert.match(pictured.message, /^Couldn't picture it: nothing matches e\d+\.$/)
  }).pipe(Effect.provide(news)))

it.effect("ticks a box only if it is ticked in the end, and clears no radio button", () =>
  Effect.gen(function*() {
    yield* Page.goto("https://boxes.example")
    yield* Page.evaluate(Schema.Void, () => {
      const [kept, done] = globalThis.Array.from(document.querySelectorAll("input"))
      kept?.addEventListener("click", (event) => event.preventDefault())
      done?.addEventListener("click", () => done.closest("label")?.remove())
    })
    yield* Page.check(Locator.label("Done"))
    const kept = yield* Effect.flip(Page.check(Locator.label("Kept")))
    const radio = yield* Effect.flip(Page.check(Locator.label("Post"), false))
    yield* Page.check(Locator.label("Pick up"), false)
    assert.deepStrictEqual([kept.message, kept.reachedPage, radio.message, radio.reachedPage], [
      `Couldn't tick it: checkbox "Kept" is as it was, though it was pressed.`,
      true,
      `Couldn't clear it: radio "Post" is another kind of element.`,
      false
    ])
    assert.deepStrictEqual(yield* TestBrowser.acts, [
      "go to https://boxes.example",
      `click "Done"`,
      `click "Kept"`
    ])
  }).pipe(Effect.provide(TestBrowser.layer({
    "https://boxes.example": `<label><input type="checkbox"> Kept</label><label><input type="checkbox"> Done</label>
      <label><input type="radio" name="how" checked> Post</label><label><input type="radio" name="how"> Pick up</label>`
  }))))

it.effect("finds a field in a row by a label from outside of that", () =>
  Effect.gen(function*() {
    yield* Page.goto("https://stock.example")
    const row = Locator.role("row").pipe(Locator.showing("Widget"))
    yield* Page.fill(Locator.label("Quantity Widget").pipe(Locator.inside(row)), "3")
    yield* Page.fill(Locator.role("textbox", { name: /^Price/ }).pipe(Locator.inside(row)), "4")
    assert.deepStrictEqual(yield* values, ["3", "4"])
  }).pipe(Effect.provide(TestBrowser.layer({
    "https://stock.example": `<table><tr><th>Name</th><th id="q">Quantity</th><th id="p">Price</th></tr>
      <tr><td id="w">Widget</td><td><input aria-labelledby="q w"></td><td><input aria-labelledby="p w"></td></tr>
      </table>`
  }))))

it.effect("takes no picture of a part that is nowhere", () =>
  Effect.gen(function*() {
    yield* Page.goto("https://news.example")
    const box = { x: 1, y: 2, width: 3, height: 4 }
    const wrong = [{ width: -3 }, { height: 0 }, { width: Infinity }, { y: -Infinity }, { x: NaN }]
    const said = yield* Effect.forEach(
      wrong,
      (part) => Effect.map(Effect.flip(Page.screenshotOf({ ...box, ...part })), ({ message }) => message),
      { concurrency: 1 }
    )
    const places = ["1, 2", "1, 2", "1, 2", "1, -Infinity", "NaN, 2"]
    assert.deepStrictEqual(
      said,
      Array.map(places, (place) => `Couldn't take a screenshot: the part at ${place} is hidden.`)
    )
    assert.deepStrictEqual((yield* Page.screenshotOf(box)).box, box)
  }).pipe(Effect.provide(news)))

it.effect("follows a part of the page, each time it changes", () =>
  Effect.gen(function*() {
    yield* Page.goto("https://form.example")
    const name = Locator.label("Name")
    const seen = yield* Page.follow(Page.textOf(name)).pipe(
      Stream.tap((text) => text.length < 6 ? Page.fill(name, `${text}er`) : Effect.void),
      Stream.takeUntil((text) => text.length >= 6),
      Stream.runCollect
    )
    assert.deepStrictEqual(seen, ["old", "older", "olderer"])
  }).pipe(Effect.provide(form)))
