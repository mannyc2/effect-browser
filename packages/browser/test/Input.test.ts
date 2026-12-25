/** What the keyboard and the mouse of a tab send to a made-up Chrome. */
import { Input, Page as Chrome, TestCdp } from "@effect-browser/cdp"
import { assert, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Redacted from "effect/Redacted"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as TestClock from "effect/testing/TestClock"
import type { Document } from "../src/internal/chrome/document.ts"
import * as Acting from "../src/internal/chrome/input.ts"
import { here } from "../src/internal/chrome/session.ts"
import { Act } from "../src/internal/page/actTypes.ts"
import { Element, type Point } from "../src/internal/page/outlineTypes.ts"
import type { Tab } from "../src/internal/page/pageTypes.ts"
import { refOf } from "../src/internal/page/tree.ts"
import { trusted } from "../src/internal/page/trusted.ts"
import { NotUsable } from "../src/PageError.ts"
import { Path, Typing } from "../src/Presentation.ts"

const url = "https://a.example"
const element = (name: string) =>
  new Element({ ref: refOf(name === "Name" ? "e1" : "e2"), role: "textbox", name, within: "" })
const fill = (text: string) => Act.cases.Fill.make({ url, element: element("Name"), text })
const type = (text: string) => Act.cases.Type.make({ url, element: element("Name"), text })
const click = Act.cases.Click.make({ url, element: element("Send"), button: "left", count: 1 })
/** What our script says of a field that keeps the cursor. */
const field = {
  place: { box: { x: 100, y: 50, width: 20, height: 10 }, came: true, leaves: false },
  arm: true,
  focus: "text",
  rest: "stays"
}

/** Does an act on a page of which our script says this, and gives what that was asked, and when the act was judged. */
const act = Effect.fnUntraced(function*(
  what: Act,
  { on, order = [], redirects = 0, says = field, stays = true }: {
    readonly on?: Point
    readonly order?: Array<string>
    /** How many servers send the page on to another while it is on its way. */
    readonly redirects?: number
    readonly says?: Record<string, unknown>
    readonly stays?: boolean
  } = {}
) {
  let asked = 0
  const document = trusted<Document>({
    ask: (method: string) =>
      Effect.sync(() => {
        order.push(method)
        return says[method]
      }),
    freed: Effect.void,
    redirects: () => asked++ * redirects,
    shown: Effect.succeed("came"),
    stays: Effect.succeed(Effect.succeed(stays))
  })
  const carryOut = Acting.make(yield* here, document, () => Effect.void, () => trusted<Tab>({}))
  const reached = Effect.sync(() => {
    order.push("judged")
  })
  yield* carryOut(what, { on, to: undefined }, reached)
  return order
})
/** What was typed, by a key or without one, in the order that Chrome got it. */
const typed = Effect.map(TestCdp.sent, (all) =>
  Array.flatMap(all, ({ params }) => {
    const { text } = trusted<{ readonly text?: string }>(params)
    return text === undefined ? [] : [text]
  }))
const quiet = Effect.repeat(Effect.yieldNow, { times: 100 })

it.effect("a text is typed letter by letter, but for line breaks and letters without a key, a long one at once", () =>
  Effect.gen(function*() {
    const long = String.repeat("word ", 40)
    yield* act(fill("a\nb é"))
    yield* act(fill(long))
    assert.deepStrictEqual(yield* typed, ["a", "\n", "b", " ", "é", long])
  }).pipe(Effect.provide(TestCdp.layer([]))))

it.effect("a text stops where its field has gone, or its page", () =>
  Effect.gen(function*() {
    const why = (what: Act, says: Record<string, unknown>, stays: boolean) => Effect.flip(act(what, { says, stays }))
    const is = (because: "moving" | "replaced") => new NotUsable({ target: `textbox "Name"`, because })
    const gone = { ...field, rest: "gone" }
    assert.deepStrictEqual(yield* why(fill("abc"), gone, true), is("moving"))
    assert.deepStrictEqual(yield* why(type("xyz"), gone, true), is("replaced"))
    assert.deepStrictEqual(yield* why(fill("123"), field, false), is("replaced"))
    assert.deepStrictEqual(yield* why(fill("456"), { ...field, focus: "gone" }, true), is("moving"))
    assert.deepStrictEqual(yield* typed, ["a", "x"])
  }).pipe(Effect.provide(TestCdp.layer([]))))

it.live("where a thing is gets looked at once more after the act was judged, right before the press", () =>
  Effect.gen(function*() {
    const select = Act.cases.Select.make({ url, element: element("Country"), options: ["Norway"] })
    const drag = Act.cases.Drag.make({ url, element: element("Card"), to: element("Bin") })
    assert.deepStrictEqual(yield* act(click), ["place", "judged", "place"])
    assert.deepStrictEqual(yield* act(click, { on: { x: 1, y: 2 } }), ["judged", "arm"])
    assert.deepStrictEqual(yield* act(fill("a")), ["place", "judged", "place", "focus"])
    assert.deepStrictEqual(yield* act(select), ["place", "judged", "place", "choose"])
    assert.deepStrictEqual((yield* act(drag)).slice(0, 3), ["place", "judged", "place"])
  }).pipe(Effect.provide(TestCdp.layer([]))))

it.effect("a page counts as asked for unless Chrome says why its server never was", () => {
  const goto = Act.cases.Goto.make({ url, to: "https://shop.example/order" })
  let answer: Effect.Effect<{ readonly errorText?: string }> = Effect.succeed({})
  return Effect.gen(function*() {
    const isAsked = (errorText: string, first: Effect.Effect<void> = Effect.void) => {
      answer = Effect.as(first, { errorText })
      const order: Array<string> = []
      const failing = Effect.flip(act(goto, { order, redirects: first === Effect.void ? 0 : 1 }))
      return Effect.map(failing, () => order.length > 0)
    }
    const broken = ["net::ERR_EMPTY_RESPONSE", "net::ERR_CONNECTION_RESET", "net::ERR_ABORTED", "net::ERR_TIMED_OUT"]
    const unsent = ["net::ERR_CONNECTION_REFUSED", "net::ERR_NAME_NOT_RESOLVED", "Cannot navigate to invalid URL"]
    const said = yield* Effect.forEach([...broken, ...unsent], (why) => isAsked(why), { concurrency: 1 })
    assert.deepStrictEqual(said, [true, true, true, true, false, false, false])
    // The first server got it, and sent the page on to one that isn't there.
    assert.isTrue(yield* isAsked("net::ERR_NAME_NOT_RESOLVED", Effect.yieldNow))
  }).pipe(Effect.provide(TestCdp.layer([TestCdp.reply(Chrome.navigate, () => answer)])))
})

it.effect("a secret goes into no field that anyone can read", () =>
  Effect.gen(function*() {
    const secret = Redacted.make("hunter2")
    const fill = Act.cases.Fill.make({ url, element: element("Name"), text: secret })
    const type = Act.cases.Type.make({ url, element: element("Name"), text: secret })
    const why = [
      yield* Effect.flip(act(fill, { says: { ...field, focus: "readable" } })),
      yield* Effect.flip(act(type, { says: { ...field, conceal: false } }))
    ]
    assert.deepStrictEqual(Array.map(why, ({ _tag }) => _tag), ["Refused", "Refused"])
    assert.deepStrictEqual(yield* typed, [])
    yield* act(type, { says: { ...field, conceal: true } })
    assert.deepStrictEqual(yield* typed, Array.fromIterable("hunter2"))
  }).pipe(Effect.provide(TestCdp.layer([]))))

it.effect("nothing is pressed at a point where something else is by now", () =>
  Effect.gen(function*() {
    const error = yield* Effect.flip(act(click, { on: { x: 1, y: 2 }, says: { ...field, arm: false } }))
    assert.deepStrictEqual(error, new NotUsable({ target: `textbox "Send"`, because: "moving" }))
    const sent = Array.flatMap(yield* TestCdp.sent, ({ params }) => {
      const { type } = trusted<{ readonly type?: string }>(params)
      return type === undefined ? [] : [type]
    })
    assert.deepStrictEqual(sent, ["mouseMoved"])
  }).pipe(Effect.provide(TestCdp.layer([]))))

it.effect("shown typing keeps its pace, though Chrome answers nothing", () =>
  Effect.gen(function*() {
    const byLetter = (text: string) => Stream.tap(Stream.fromIterable(text), () => Effect.sleep("100 millis"))
    yield* act(type("abcdef")).pipe(
      Effect.provideService(Typing, byLetter),
      Effect.forkScoped({ startImmediately: true })
    )
    yield* quiet
    yield* Effect.repeat(Effect.andThen(TestClock.adjust("100 millis"), quiet), { times: 2 })
    assert.deepStrictEqual(yield* typed, ["a", "b", "c"])
  }).pipe(
    Effect.scoped,
    Effect.provide(TestCdp.layer([TestCdp.reply(Input.dispatchKeyEvent, () => Effect.never)]))
  ))

it.live("a drag that is given up leaves the window with what it holds, and lets go there", () =>
  Effect.gen(function*() {
    const there = yield* Deferred.make<void>()
    let ways = 0
    const stays = Stream.fromEffect(Effect.andThen(Deferred.succeed(there, undefined), Effect.never))
    const way = () =>
      ++ways === 1 ? Stream.succeed({ x: 110, y: 55 }) : Stream.concat(Stream.succeed({ x: 300, y: 55 }), stays)
    const dragging = yield* act(Act.cases.Drag.make({ url, element: element("Card"), to: element("Bin") })).pipe(
      Effect.provideService(Path, way),
      Effect.forkChild
    )
    yield* Deferred.await(there)
    yield* Fiber.interrupt(dragging)
    const sent = Array.flatMap(yield* TestCdp.sent, ({ params }) => {
      const { type, x, y } = trusted<{ readonly type?: string; readonly x: number; readonly y: number }>(params)
      return type === undefined ? [] : [[type, x, y]]
    })
    assert.deepStrictEqual(Array.takeRight(sent, 4), [
      ["mouseMoved", 300, 55],
      ["mouseMoved", -1, -1],
      ["dragCancel", -1, -1],
      ["mouseReleased", -1, -1]
    ])
  }).pipe(Effect.provide(TestCdp.layer([
    TestCdp.reply(Input.dispatchMouseEvent, ({ buttons, type }) =>
      type === "mouseMoved" && buttons === 1
        ? TestCdp.emit(Input.dragIntercepted, { data: { items: [], dragOperationsMask: 1 } })
        : Effect.void)
  ]))))
