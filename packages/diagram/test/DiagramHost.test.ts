/** A film's host over a made-up page: its parts, what contacts become, the page's time, and what it can't do. */
import { DiagramHost } from "@effect-browser/diagram"
import { assert, describe, it } from "@effect/vitest"
import * as Act from "effect-browser/Act"
import * as Locator from "effect-browser/Locator"
import * as Page from "effect-browser/Page"
import * as TestBrowser from "effect-browser/TestBrowser"
import type { Frame } from "effect-diagram/Film"
import { Capture, Changes, Input, PageClock, Screen } from "effect-diagram/Host"
import * as DiagramPage from "effect-diagram/Page"
import * as Scene from "effect-diagram/Scene"
import * as Script from "effect-diagram/Script"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as Order from "effect/Order"
import * as Schema from "effect/Schema"

const shop = TestBrowser.layer({
  "https://shop.example": `<title>Shop</title><h1>Teapots</h1><button data-testid="buy">Buy it</button>
    <label>Name <input data-testid="name"></label><p data-testid="price">1</p><p data-testid="price">2</p>`
})
const parts = Layer.succeed(
  DiagramHost.Parts,
  DiagramHost.Parts.of({
    title: Locator.role("heading"),
    basket: Locator.role("dialog")
  })
)
const host = DiagramHost.layer.pipe(Layer.provide(parts), Layer.provideMerge(shop))
const visit = Page.goto("https://shop.example")

const contact = (fact: Script.ContactFact): Script.Contact => ({
  fact,
  index: 0,
  time: Duration.zero,
  frame: Script.Frame.make(0),
  force: 0
})
const frame = (more: Partial<Frame> = {}): Frame => ({
  index: 0,
  time: Duration.zero,
  scene: Scene.empty(640, 360),
  scroll: 0,
  poses: [],
  cues: [],
  ...more
})
const isDrawn = Page.evaluate(Schema.Boolean, () => document.querySelector("effect-browser-film") !== null)

describe("the page", () => {
  it.effect("has a part for each name that means one element", () =>
    Effect.gen(function*() {
      yield* visit
      const page = yield* DiagramPage.Page
      const { parts, view } = yield* page.now
      const labels = Array.map(HashMap.toEntries(parts), ([part, { label }]) => `${part}: ${label}`)
      assert.deepStrictEqual(Array.sort(labels, Order.String), ["buy: Buy it", "name: Name", "title: Teapots"])
      assert.deepStrictEqual([view.x, view.y], [0, 0])
    }).pipe(Effect.provide(host)))

  it.effect("keeps a film's picture out of what the page shows, and takes it away in the end", () =>
    Effect.gen(function*() {
      yield* Effect.gen(function*() {
        yield* visit
        const before = yield* Page.text
        yield* (yield* Screen).show(frame())
        assert.deepStrictEqual([yield* isDrawn, yield* Page.text], [true, before])
      }).pipe(Effect.provide(DiagramHost.layer))
      assert.isFalse(yield* isDrawn)
    }).pipe(Effect.provide(shop)))

  it.effect("tells when a part next changes, by the page's own time", () =>
    Effect.gen(function*() {
      yield* visit
      const clock = yield* PageClock
      const changes = yield* Changes
      yield* clock.hold
      const change = yield* Effect.forkChild(changes.next("title"), { startImmediately: true })
      yield* Page.evaluate(Schema.Void, () => {
        setTimeout(() => document.querySelector("h1")?.append(" and cups"), 30)
      })
      yield* clock.step(Duration.millis(20))
      yield* clock.step(Duration.millis(40))
      assert.deepStrictEqual(yield* Fiber.join(change), Duration.millis(40))
    }).pipe(Effect.provide(host)))
})

describe("contacts", () => {
  it.effect("are acts of the page", () =>
    Effect.gen(function*() {
      yield* visit
      const input = yield* Input
      yield* input.perform(contact({ _tag: "Hovered", part: "title" }))
      yield* input.perform(contact({ _tag: "Pressed", part: "buy", clicks: 2 }))
      yield* input.perform(contact({ _tag: "Typed", part: "name", text: "Ada" }))
      yield* input.perform(contact({ _tag: "Scrolled", to: "buy" }))
      assert.deepStrictEqual(yield* TestBrowser.acts, [
        "go to https://shop.example",
        `hover "Teapots"`,
        `double-click "Buy it"`,
        `fill "Name" with "Ada"`,
        `scroll "Buy it" by 0, 0`
      ])
    }).pipe(Effect.provide(host)))

  it.effect("are stopped by a guard, and say why they came to nothing", () =>
    Effect.gen(function*() {
      yield* visit
      const input = yield* Input
      const buy = input.perform(contact({ _tag: "Pressed", part: "buy" }))
      const refused = yield* Effect.flip(buy.pipe(Act.guard(() => Effect.succeed(false))))
      const missing = yield* Effect.flip(input.perform(contact({ _tag: "Pressed", part: "sell" })))
      const held = yield* Effect.flip(input.perform(contact({ _tag: "Held", part: "buy" })))
      assert.deepStrictEqual([refused.operation, missing.operation], ["perform", "perform"])
      assert.include(refused.reason, "A guard said no.")
      assert.include(missing.reason, "sell")
      assert.include(held.reason, "a test browser has no Chrome")
    }).pipe(Effect.provide(host)))
})

describe("the page's time", () => {
  /** Notes what the page's timers do, and when by its own clock. */
  const begin = Page.evaluate(Schema.Void, () => {
    const began = performance.now()
    const date = Date.now()
    const said: Array<string> = []
    const say = (what: string) => said.push(`${what} ${Math.round(performance.now() - began)}`)
    Reflect.set(window, "said", said)
    setInterval(() => say("each"), 40)
    setTimeout(() => {
      void Promise.resolve().then(() => setTimeout(() => say("then"), 30))
    }, 15)
    clearTimeout(setTimeout(() => say("never"), 10))
    requestAnimationFrame(() => say(`frame, ${Date.now() - date} ms by the date, at`))
  })
  const said = Page.evaluate(Schema.Array(Schema.String), () => Reflect.get(window, "said"))

  it.effect("goes on only as far as it is stepped, each timer at its own time", () =>
    Effect.gen(function*() {
      yield* visit
      const clock = yield* PageClock
      yield* clock.hold
      yield* begin
      yield* clock.step(Duration.millis(10))
      const first = yield* said
      yield* clock.step(Duration.millis(100))
      yield* clock.release
      const rest = Array.drop(yield* said, first.length)
      assert.deepStrictEqual(first, ["frame, 10 ms by the date, at 10"])
      assert.deepStrictEqual(Array.take(rest, 3), ["each 40", "then 45", "each 80"])
    }).pipe(Effect.provide(host)))

  it.effect("goes on in a page that comes later", () =>
    Effect.gen(function*() {
      yield* visit
      const clock = yield* PageClock
      yield* clock.hold
      yield* clock.step(Duration.millis(500))
      yield* visit
      yield* clock.step(Duration.millis(600))
      yield* begin
      yield* clock.step(Duration.millis(645))
      assert.deepStrictEqual(yield* said, ["each 40", "then 45", "frame, 45 ms by the date, at 45"])
    }).pipe(Effect.provide(host)))
})

describe("what it can't do, it says", () => {
  it.effect("poses, turned cameras, and films larger than the window", () =>
    Effect.gen(function*() {
      yield* visit
      const screen = yield* Screen
      const { capture } = yield* Capture
      const reasonOf = (shown: Frame) => Effect.map(Effect.flip(capture(shown)), ({ reason }) => reason)
      const posed = frame({ poses: [{ part: "buy", transform: [1, 0, 0, 1, 9, 0] }] })
      const turned = frame({ scene: { ...Scene.empty(640, 360), camera: [0, 1, -1, 0, 0, 0] } })
      assert.include((yield* Effect.flip(screen.show(posed))).reason, "poses")
      assert.include(yield* reasonOf(turned), "turns")
      assert.include(yield* reasonOf(frame({ scene: Scene.empty(4000, 3000) })), "4000x3000")
      assert.include(yield* reasonOf(frame()), "a test browser has no Chrome")
    }).pipe(Effect.provide(host)))
})
