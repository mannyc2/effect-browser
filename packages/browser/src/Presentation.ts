/**
 * Acts performed for viewers. `perform` is a person's way of doing things, made of the parts below. Each part says, as a
 * stream, how one gesture plays out over time, and can be swapped with `Effect.provideService`.
 */
import * as Context from "effect/Context"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Random from "effect/Random"
import * as Schedule from "effect/Schedule"
import * as Stream from "effect/Stream"
import { transform } from "./Act.ts"
import type { Box, Point } from "./internal/page/outlineTypes.ts"
import { Page } from "./internal/page/pageTypes.ts"
import { call } from "./internal/page/source.ts"
import { unlessSet } from "./internal/page/unlessSet.ts"

// The parts. Each is instant, unless `perform` is in place. One that you provide is used instead, on either side of
// `perform`.

/** The way to a target: where the pointer is, each time the stream emits. It ends at the last, which must lie in `to`. */
export type Way = (from: Point, to: Box) => Stream.Stream<Point, never, Page>
/** How the pointer gets to a target. */
export const Path = /*#__PURE__*/ Context.Reference<Way>("effect-browser/Presentation/Path", {
  defaultValue: () => (_, { height, width, x, y }) => Stream.succeed({ x: x + width / 2, y: y + height / 2 })
})
/**
 * How text is typed: each piece, at the time it is typed, however long Chrome takes to answer. A text that comes whole is
 * typed as fast as the page can take it. A secret comes as bullets, one for each letter.
 */
export const Typing = /*#__PURE__*/ Context.Reference<(text: string) => Stream.Stream<string>>(
  "effect-browser/Presentation/Typing",
  { defaultValue: () => Stream.succeed }
)
/** How the wheel turns: how far it has got, each time the stream emits, up to `by`. */
export const Scrolling = /*#__PURE__*/ Context.Reference<(by: Point) => Stream.Stream<Point>>(
  "effect-browser/Presentation/Scrolling",
  { defaultValue: () => Stream.succeed }
)

// What `perform` uses, to build another way of doing things from.

/** Milliseconds between two places of the pointer. */
const tick = 16
/** A curve with a person's speed and small corrections. */
export const humanPath = (from: Point, to: Box): Stream.Stream<Point> =>
  Stream.unwrap(Effect.gen(function*() {
    const dx = to.x + to.width * (yield* Random.nextBetween(0.35, 0.65)) - from.x
    const dy = to.y + to.height * (yield* Random.nextBetween(0.35, 0.65)) - from.y
    const far = Math.hypot(dx, dy)
    const bend = yield* Random.nextBetween(-0.12, 0.12)
    const size = Math.min(to.width, to.height)
    const steps = Math.max(2, Math.round((250 + 110 * Math.log2(1 + far / Math.max(8, size))) / tick))
    return Stream.range(1, steps).pipe(
      Stream.map((step) => {
        const t = step / steps
        const done = t * t * t * (10 - 15 * t + 6 * t * t)
        const aside = bend * Math.sin(Math.PI * done)
        return { x: from.x + dx * done - dy * aside, y: from.y + dy * done + dx * aside }
      }),
      Stream.schedule(Schedule.spaced(tick))
    )
  }))
/** Uneven gaps between keys, and longer ones between words. */
export const humanTyping = (wordsPerMinute: number) => (text: string): Stream.Stream<string> =>
  Stream.mapEffect(
    Stream.fromIterable(text),
    Effect.fnUntraced(function*(letter) {
      const gap = 12_000 / wordsPerMinute * (letter === " " ? 1.6 : 1)
      yield* Effect.sleep(gap * (yield* Random.nextBetween(0.5, 1.5)))
      return letter
    })
  )
/** Notches, in bursts. */
export const humanScrolling = (by: Point): Stream.Stream<Point> => {
  const notches = Math.max(1, Math.ceil(Math.hypot(by.x, by.y) / 100))
  return Stream.range(1, notches).pipe(
    Stream.map((notch) => ({ x: by.x * notch / notches, y: by.y * notch / notches })),
    Stream.schedule(Schedule.spaced("45 millis"))
  )
}

/** Runs in the page. Our outlines leave its element out. */
const draw = (x: number, y: number) => {
  const name = "effect-browser-pointer"
  const pointer = document.querySelector<HTMLElement>(name) ??
    document.documentElement.appendChild(document.createElement(name))
  if (pointer.style.position === "") {
    pointer.style.cssText = "position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;width:20px;height:28px"
    pointer.attachShadow({ mode: "closed" }).innerHTML = `<svg width="20" height="28" viewBox="0 0 20 28">
      <path d="M2 2v19l5-4.500 3.500 8 3.500-1.500-3.500-8H17z" fill="#111" stroke="#fff" stroke-width="1.500"/></svg>`
  }
  pointer.style.transform = `translate(${x}px, ${y}px)`
}
/** Shows the pointer on the page as it follows a path. */
export const drawn = (way: Way): Way => (from, to) =>
  Stream.unwrap(
    Effect.map(Page, (page) => Stream.tap(way(from, to), ({ x, y }) => Effect.ignore(page.evaluate(call(draw, x, y)))))
  )
/** Waits about this long before each act. An `Act.transform`. */
export const pauses = (median: Duration.Input) => <A, E, R>(program: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
  transform(
    program,
    (perform) =>
      Effect.flatMap(Random.nextBetween(0.6, 1.6), (some) => Effect.delay(perform, Duration.toMillis(median) * some))
  )

/**
 * Performs a program's acts as a person would: the pointer shows on the page and travels in a curve, keys come at typing
 * speed, the wheel turns in notches, and there is a moment's pause before each act. Put it after a guard in a pipe, and it
 * pauses only for what that lets pass.
 */
export const perform = <A, E, R>(program: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
  program.pipe(
    unlessSet(Path, drawn(humanPath)),
    unlessSet(Typing, humanTyping(90)),
    unlessSet(Scrolling, humanScrolling),
    pauses("400 millis")
  )
