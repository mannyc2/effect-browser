/** What our script in a page makes of presses and searches, in made-up documents whose elements say where they are. */
import { assert, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Formatter from "effect/Formatter"
import { Window } from "happy-dom"
import type { Ability, Placed } from "../src/internal/document/documentTypes.ts"
import { trusted } from "../src/internal/page/trusted.ts"
import * as Documents from "../src/internal/testing/document.ts"

/** Each element is at the place that its `data-at` says: x, y, width and height. Where several are, the last one is on top. */
const layout = `(() => {
  const boxOf = (e) => {
    const [x = 0, y = 0, width = 0, height = 0] = (e.dataset?.at ?? "").split(" ").map(Number)
    return { x, y, width, height, left: x, top: y, right: x + width, bottom: y + height }
  }
  Element.prototype.getBoundingClientRect = function() { return boxOf(this) }
  Element.prototype.getClientRects = function() { return [boxOf(this)] }
  document.elementFromPoint = (x, y) => [...document.querySelectorAll("[data-at]")].findLast((e) => {
    const { bottom, left, right, top } = boxOf(e)
    return x >= left && x < right && y >= top && y < bottom
  }) ?? null
})()`
const page = (html: string) => {
  const open = Documents.opening(Window, [layout], () => Promise.reject(new Error("Nothing is fetched.")))
  const window = open("https://a.example", `<style>* { visibility: visible }</style>${html}`)
  const { ask } = Documents.make(() => window)
  const run = (code: string) => trusted<unknown>(window.eval(code))
  return {
    run,
    refAt: (x: number, y: number) => ask("at", x, y, 0) ?? "",
    /** Looks for an element, with the pointer there or still elsewhere. */
    place: (ref: string, can: Ability, { isThere = false, patience = 0 } = {}) =>
      Effect.promise(() => ask("place", ref, can, patience, isThere)),
    painted: Effect.promise(() => ask("painted")),
    quiet: (ms: number) => Effect.promise(() => ask("quiet", ms)),
    /** What a person's hand does to an element, and which of these events the page got. */
    press: (selector: string, ...types: ReadonlyArray<string>) =>
      run(`(() => {
        const got = []
        const e = document.querySelector(${Formatter.formatJson(selector)})
        for (const type of ${Formatter.formatJson(types)}) {
          const event = new MouseEvent(type, { bubbles: true, cancelable: true, composed: true })
          Object.defineProperty(event, "isTrusted", { value: true })
          e.addEventListener(type, () => got.push(type), { once: true })
          e.dispatchEvent(event)
        }
        return got.join(" ")
      })()`)
  }
}
const click = ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]
const all = Array.join(click, " ")

it.live("a search that was given up leaves the next act alone, though what it was for can be pressed by then", () =>
  Effect.gen(function*() {
    const cover = `<i data-at="0 0 100 20"></i>`
    const { painted, place, press, refAt, run } = page(
      `<button data-at="0 0 100 20">Send</button><b data-at="0 40 20 20">Agree</b>`
    )
    const [send, agree] = [refAt(5, 5), refAt(5, 45)]
    run(`document.body.insertAdjacentHTML("beforeend", '${cover}')`)
    const givenUp = yield* Effect.forkChild(place(send, "click", { patience: 1000 }), { startImmediately: true })
    yield* Effect.sleep("20 millis")
    assert.property(yield* place(agree, "click"), "box")
    run(`document.querySelector("i").remove()`)
    yield* Effect.sleep("150 millis")
    assert.strictEqual(press("b", ...click), all)
    assert.strictEqual(yield* painted, "came")
    assert.deepStrictEqual(yield* Fiber.join(givenUp), { because: "moving" })
  }))

it.live("the second press of a double-click gets to what the first one did, drawn anew or not, and to nothing else", () =>
  Effect.gen(function*() {
    const twice = Effect.fnUntraced(function*(next: string) {
      const { painted, place, press, refAt, run } = page(`<p><button data-at="0 0 100 20">Edit</button></p>`)
      yield* place(refAt(5, 5), "click", { isThere: true })
      const first = press("button", ...click)
      run(`document.querySelector("p").innerHTML = '<button data-at="0 0 100 20">${next}</button>'`)
      return [first, press("button", ...click, "dblclick"), yield* painted]
    })
    assert.deepStrictEqual(yield* twice("Edit"), [all, `${all} dblclick`, "came"])
    assert.deepStrictEqual(yield* twice("Delete"), [all, "", "cut"])
  }))

it.live("a press on a row isn't for a button that the pointer brought up in it, but for one that was there", () =>
  Effect.gen(function*() {
    const button = `<button data-at="40 0 20 20">Archive</button>`
    const comes = `document.querySelector("div").insertAdjacentHTML("beforeend", '${button}')`
    const row = (inside = "") => {
      const made = page(`<div data-at="0 0 100 20">Letter ${inside}</div>`)
      return { ...made, ref: made.refAt(5, 5) }
    }
    const { place, ref, run } = row()
    assert.property(yield* place(ref, "click"), "box")
    run(comes)
    const covered: Placed = { because: "covered", by: `button "Archive"` }
    assert.deepStrictEqual(yield* place(ref, "click", { isThere: true }), covered)
    // With the pointer there already, the next try finds it there from the start.
    assert.deepStrictEqual(yield* place(ref, "click"), covered)
    assert.property(yield* place(ref, "hover", { isThere: true }), "box")

    const late = row()
    yield* late.place(late.ref, "click", { isThere: true })
    late.run(comes)
    assert.deepStrictEqual([late.press("button", ...click), yield* late.painted], ["", "strayed"])

    const before = row(button)
    yield* before.place(before.ref, "click")
    assert.property(yield* before.place(before.ref, "click", { isThere: true }), "box")
    assert.deepStrictEqual([before.press("button", ...click), yield* before.painted], [all, "came"])
  }))

it.live("a page that shows nothing yet gets a little longer to be quiet", () =>
  Effect.gen(function*() {
    const { quiet, run } = page(`<div></div><script></script>`)
    const shown = () => run(`document.querySelector("div").textContent`)
    run(`setTimeout(() => { document.querySelector("div").textContent = "Here" }, 250)`)
    yield* quiet(150)
    assert.strictEqual(shown(), "Here")
    const [took] = yield* Effect.timed(quiet(150))
    assert.isBelow(Duration.toMillis(took), 400)
  }))
