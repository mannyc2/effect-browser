/** HumanStrokes: a recorded way fits any two places, on time and in the window. */
import { HumanStrokes } from "@effect-browser/human-strokes"
import { assert, it } from "@effect/vitest"
import type * as Outline from "effect-browser/Outline"
import * as Page from "effect-browser/Page"
import * as TestBrowser from "effect-browser/TestBrowser"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Number from "effect/Number"
import * as Random from "effect/Random"
import * as Stream from "effect/Stream"
import * as TestClock from "effect/testing/TestClock"

const nothing = TestBrowser.layer({})
const spot = (x: number, y: number, size = 0): Outline.Box => ({ x, y, width: size, height: size })

/** Each point of a way, and when it came, in a window of 1280 by 800. `busy` is how long the page takes for each. */
const follow = Effect.fnUntraced(function*(from: Outline.Point, to: Outline.Box, seed: number, busy = 0) {
  const points: Array<{ readonly at: number; readonly to: Outline.Point }> = []
  const start = yield* Clock.currentTimeMillis
  const going = yield* HumanStrokes.path(from, to).pipe(
    Stream.runForEach((to) =>
      Effect.flatMap(Clock.currentTimeMillis, (now) => {
        points.push({ at: now - start, to })
        return Effect.sleep(busy)
      })
    ),
    Random.withSeed(seed),
    Effect.updateService(Page.Page, (page) => ({ ...page, evaluate: () => Effect.succeed([1280, 800]) })),
    Effect.forkChild({ startImmediately: true })
  )
  yield* TestClock.adjust("10 seconds")
  yield* Fiber.join(going)
  return { points, last: points[points.length - 1] }
})
const seeds = Array.range(1, 5)

it.effect("goes from any place to any other, and not beyond the window's edges", () =>
  Effect.gen(function*() {
    const places = [{ x: 0, y: 0 }, { x: 1279, y: 0 }, { x: 1279, y: 799 }, { x: 0, y: 799 }, { x: 600, y: 3 }]
    const ways = Array.flatMap(
      places,
      (from) => Array.flatMap(places, (to) => Array.map(seeds, (seed) => ({ from, to, seed })))
    )
    yield* Effect.forEach(ways, ({ from, seed, to }) =>
      Effect.map(follow(from, spot(to.x, to.y), seed), ({ last, points }) => {
        assert.deepStrictEqual(last?.to, to)
        const outside = Array.filter(points, ({ to: { x, y } }) =>
          x < 0 || y < 0 || x > 1279 || y > 799)
        assert.deepStrictEqual(outside, [])
      }), { concurrency: 1, discard: true })
  }).pipe(Effect.provide(nothing)))

it.effect("goes the way of one person or another, and ends in the middle of its target", () =>
  Effect.gen(function*() {
    const ways = yield* Effect.forEach(seeds, (seed) => follow({ x: 100, y: 400 }, spot(900, 300, 40), seed), {
      concurrency: 1
    })
    for (const { last, points } of ways) {
      const at = last?.at ?? 0
      const x = last?.to.x ?? 0
      const y = last?.to.y ?? 0
      assert.isTrue(
        Number.between(x, { minimum: 914, maximum: 926 }) && Number.between(y, { minimum: 314, maximum: 326 }),
        `it ended at ${x}, ${y}`
      )
      assert.isTrue(points.length > 4 && at > 100 && at <= 2000, `${points.length} points in ${at} ms`)
      assert.isTrue(Array.every(points, ({ at }, i) => i === 0 || at - (points[i - 1]?.at ?? 0) >= 16))
    }
    const times = Array.map(ways, ({ points }) => Array.join(Array.map(points, ({ at }) => `${at}`), " "))
    assert.isAbove(new Set(times).size, 2)
  }).pipe(Effect.provide(nothing)))

it.effect("arrives on time where the page is slow to follow", () =>
  Effect.forEach(seeds, (seed) =>
    Effect.gen(function*() {
      const quick = yield* follow({ x: 100, y: 400 }, spot(900, 300), seed)
      const slow = yield* follow({ x: 100, y: 400 }, spot(900, 300), seed, 80)
      assert.isBelow(slow.points.length, quick.points.length)
      assert.deepStrictEqual(slow.last?.to, quick.last?.to)
      const late = (slow.last?.at ?? Infinity) - (quick.last?.at ?? 0)
      assert.isTrue(Number.between(late, { minimum: 0, maximum: 80 }), `it was ${late} ms late`)
    }), { concurrency: 1, discard: true }).pipe(Effect.provide(nothing)))

it.effect("makes a recorded way smaller where none is as short", () =>
  Effect.forEach(seeds, (seed) =>
    Effect.map(follow({ x: 100, y: 400 }, spot(110, 400), seed), ({ last, points }) => {
      assert.deepStrictEqual(last?.to, { x: 110, y: 400 })
      const at = last?.at ?? 0
      assert.isTrue(at > 50 && at < 1000, `it took ${at} ms`)
      // No stroke travels more than one and a half times its length. The rest is for rounding.
      assert.isTrue(Array.every(points, ({ to: { x, y } }) => Math.hypot(x - 100, y - 400) < 16))
    }), { concurrency: 1, discard: true }).pipe(Effect.provide(nothing)))

it.effect("is there at once where there is no way to go", () =>
  Effect.gen(function*() {
    const { points } = yield* follow({ x: 100, y: 400 }, spot(101, 400), 1)
    assert.deepStrictEqual(points, [{ at: 0, to: { x: 101, y: 400 } }])
  }).pipe(Effect.provide(nothing)))
