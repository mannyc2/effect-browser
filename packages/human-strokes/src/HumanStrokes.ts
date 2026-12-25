/**
 * Pointer paths recorded from people, in place of those that `Presentation` works out. The recordings are part of the
 * package's code, so nothing is read or fetched, and a path takes apart only the one that it follows.
 */
import * as Page from "effect-browser/Page"
import type * as Presentation from "effect-browser/Presentation"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Predicate from "effect/Predicate"
import * as Random from "effect/Random"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { recorded } from "./internal/recorded.ts"

/** From the shortest to the longest. Each begins with its length in pixels. */
const strokes = /*#__PURE__*/ String.split(recorded, ";")
/** How many a path is chosen from: those whose length is the nearest, so that few are stretched much. */
const choices = 30
const Size = /*#__PURE__*/ Schema.Tuple([Schema.Finite, Schema.Finite])

/** Where the pointer was at which millisecond, from 0, 0 on. A sample is written as what it adds to the one before. */
const samplesOf = (stroke: string) =>
  Array.scan(
    Array.map(
      Array.drop(String.split(stroke, " "), 1),
      (sample) => Array.map(String.split(sample, ","), (part) => globalThis.Number(part))
    ),
    { at: 0, x: 0, y: 0 },
    ({ at, x, y }, [wait, right = 0, down = 0]) => ({ at: at + wait, x: x + right, y: y + down })
  )

/**
 * A recorded path between two places, for `Presentation.Path`: one that a person took over about that distance, turned,
 * scaled and perhaps mirrored to fit, in the time that it took them. Like a pointer on a screen, it stops at the edges.
 *
 * The recorded ones are 30 to 3,779 pixels long. A shorter way is one of the 30 shortest made smaller, and still takes
 * its 0.1 to 0.8 seconds. Under 2 pixels there is no way to show, so the pointer is there at once.
 */
export const path: Presentation.Way = (from, to) =>
  Stream.unwrap(Effect.gen(function*() {
    const goal = {
      x: to.x + to.width * (yield* Random.nextBetween(0.35, 0.65)),
      y: to.y + to.height * (yield* Random.nextBetween(0.35, 0.65))
    }
    const dx = goal.x - from.x
    const dy = goal.y - from.y
    const far = Math.hypot(dx, dy)
    if (far < 2) return Stream.succeed(goal)
    const shorter = Array.countBy(strokes, (stroke) => globalThis.Number.parseFloat(stroke) < far)
    const first = Number.clamp(shorter - choices / 2, { minimum: 0, maximum: strokes.length - choices })
    const stroke = yield* Effect.orDie(Random.choice(Array.take(Array.drop(strokes, first), choices)))
    const samples = samplesOf(stroke)
    const end = Array.lastNonEmpty(samples)
    const square = end.x * end.x + end.y * end.y
    const side = (yield* Random.nextBoolean) ? 1 : -1
    // Without an answer it keeps between the two places, which is in the window too.
    const [width, height] = yield* Page.evaluate(Size, () => [innerWidth, innerHeight]).pipe(
      Effect.orElseSucceed(() => [0, 0] as const)
    )
    const inside = (value: number, size: number, a: number, b: number) =>
      Number.clamp(Math.round(value), { minimum: Math.min(0, a, b), maximum: Math.max(size - 1, a, b) })
    const start = yield* Clock.currentTimeMillis
    return Stream.fromIterable(Array.drop(samples, 1)).pipe(
      Stream.mapEffect(Effect.fnUntraced(function*({ at, x, y }) {
        const early = start + at - (yield* Clock.currentTimeMillis)
        // Where the page is slow to follow, the pointer is further by now, so that it still arrives on time.
        if (early < 0 && at !== end.at) return undefined
        yield* Effect.sleep(Math.max(0, early))
        if (at === end.at) return goal
        const done = (x * end.x + y * end.y) / square
        const aside = side * (y * end.x - x * end.y) / square
        return {
          x: inside(from.x + dx * done - dy * aside, width, from.x, goal.x),
          y: inside(from.y + dy * done + dx * aside, height, from.y, goal.y)
        }
      })),
      Stream.filter(Predicate.isNotUndefined)
    )
  }))
