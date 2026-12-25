/** Promise 2: no event is lost, told twice or out of order. */
import { Cdp, HeapProfiler, Network, Page, Runtime, TestCdp } from "@effect-browser/cdp"
import { assert, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Option from "effect/Option"
import * as Queue from "effect/Queue"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import { heard } from "./targets.ts"

const many = 20_000
/** Chrome tells of this many loads, and answers only then. */
const navigating = TestCdp.reply(Page.navigate, ({ url }) =>
  Effect.gen(function*() {
    for (let n = 1; n <= Number(url); n++) yield* TestCdp.emit(Page.loadEventFired, { timestamp: n })
    return { frameId: "1" }
  }))
const chrome = Effect.provide(TestCdp.layer([navigating]))
const numbers = (events: ReadonlyArray<{ readonly timestamp: number }>) =>
  Array.map(events, ({ timestamp }) => timestamp)

it.effect("whoever asks first misses nothing, however slowly it reads", () =>
  Effect.gen(function*() {
    const [quick, slow] = [yield* Cdp.subscribe(Page.loadEventFired), yield* Cdp.subscribe(Page.loadEventFired)]
    yield* Page.navigate({ url: `${many}` })
    // What Chrome told before its answer is there with the answer.
    assert.strictEqual(yield* Queue.size(quick), many)
    assert.deepStrictEqual(numbers(yield* Queue.takeAll(quick)), Array.range(1, many))
    yield* Page.navigate({ url: "3" })
    assert.deepStrictEqual(numbers(yield* Queue.takeAll(quick)), [1, 2, 3])
    assert.deepStrictEqual(numbers(yield* Queue.takeAll(slow)), [...Array.range(1, many), 1, 2, 3])
  }).pipe(Effect.scoped, chrome))
it.effect("whoever asks for the newest gets only those", () =>
  Effect.gen(function*() {
    const newest = yield* Cdp.subscribe(Page.loadEventFired, { newest: 2 })
    yield* Page.navigate({ url: "9" })
    assert.deepStrictEqual(numbers(yield* Queue.takeAll(newest)), [8, 9])
  }).pipe(Effect.scoped, chrome))
it.effect("what came before the end is still there to read", () =>
  Effect.gen(function*() {
    const loads = yield* Cdp.subscribe(Page.loadEventFired)
    yield* Page.navigate({ url: "3" })
    yield* TestCdp.lose
    yield* Effect.flip(Cdp.ended)
    const seen: Array.NonEmptyArray<number> = [0]
    const end = yield* Effect.exit(
      Stream.runForEach(Stream.fromQueue(loads), ({ timestamp }) => Effect.sync(() => seen.push(timestamp)))
    )
    assert.deepStrictEqual([seen, Exit.isFailure(end)], [[0, 1, 2, 3], true])
  }).pipe(Effect.scoped, chrome))
it.effect("nothing is heard before it is asked for, or after the scope closed", () =>
  Effect.gen(function*() {
    yield* Page.navigate({ url: "1" })
    const scope = yield* Scope.make()
    const loads = yield* Effect.provideService(Cdp.subscribe(Page.loadEventFired), Scope.Scope, scope)
    yield* heard
    assert.isTrue(Option.isNone(yield* Queue.poll(loads)))
    yield* Scope.close(scope, Exit.void)
    yield* Page.navigate({ url: "1" })
    assert.isTrue(Exit.isFailure(yield* Effect.exit(Queue.take(loads))))
  }).pipe(chrome))
it.effect("events of several kinds keep their order", () =>
  Effect.gen(function*() {
    const all = yield* Cdp.subscribe(Cdp.anyOf(Page.loadEventFired, Network.loadingFinished))
    for (const n of [1, 3]) {
      yield* TestCdp.emit(Page.loadEventFired, { timestamp: n })
      yield* TestCdp.emit(Network.loadingFinished, { requestId: "1", timestamp: n + 1, encodedDataLength: 0 })
    }
    yield* TestCdp.emit(Page.domContentEventFired, { timestamp: 5 })
    yield* heard
    assert.deepStrictEqual(
      Array.map(yield* Queue.takeAll(all), ({ method, params }) => `${method} ${params.timestamp}`),
      ["Page.loadEventFired 1", "Network.loadingFinished 2", "Page.loadEventFired 3", "Network.loadingFinished 4"]
    )
  }).pipe(Effect.scoped, chrome))

const parts = TestCdp.reply(HeapProfiler.takeHeapSnapshot, () =>
  Effect.gen(function*() {
    for (const chunk of ["{", "}"]) yield* TestCdp.emit(HeapProfiler.addHeapSnapshotChunk, { chunk })
  }))
it.effect("what a listener writes down is up to date after each command, and its failures stop nothing", () =>
  Effect.gen(function*() {
    let last = 0
    yield* Cdp.listen(Page.loadEventFired, ({ timestamp }) =>
      timestamp === 1 ? Effect.fail("no") : Effect.sync(() => {
        last = timestamp
      }))
    for (const timestamp of [1, 2, 3]) {
      yield* TestCdp.emit(Page.loadEventFired, { timestamp })
      yield* heard
      assert.strictEqual(last, timestamp === 1 ? 0 : timestamp)
    }
  }).pipe(Effect.scoped, chrome))
it.effect("what comes in parts while a command runs ends with the command", () =>
  Effect.gen(function*() {
    const snapshot = Cdp.during(HeapProfiler.addHeapSnapshotChunk, HeapProfiler.takeHeapSnapshot())
    assert.deepStrictEqual(yield* Stream.runCollect(snapshot), [{ chunk: "{" }, { chunk: "}" }])
    const refused = Cdp.during(HeapProfiler.addHeapSnapshotChunk, Runtime.evaluate({ expression: "" }))
    assert.strictEqual((yield* Effect.flip(Stream.runDrain(refused)))._tag, "CommandRefused")
  }).pipe(Effect.provide(TestCdp.layer([parts]))))
it.effect("a handler that throws harms nobody else", () =>
  Effect.gen(function*() {
    const seen: Array<number> = []
    yield* Cdp.listen(Page.loadEventFired, ({ timestamp }) => {
      if (timestamp === 1) Option.getOrThrow(Option.none())
      return Effect.sync(() => seen.push(timestamp))
    })
    yield* Page.navigate({ url: "3" })
    assert.deepStrictEqual(seen, [2, 3])
  }).pipe(Effect.scoped, chrome))
it.effect("whoever asks for an event while it is told hears the next one", () =>
  Effect.gen(function*() {
    const seen: Array<number> = []
    const scope = yield* Effect.scope
    yield* Cdp.listen(Page.loadEventFired, () =>
      Cdp.listen(Page.loadEventFired, ({ timestamp }) =>
        Effect.sync(() => seen.push(timestamp))).pipe(
          Effect.provideService(Scope.Scope, scope)
        ))
    yield* Page.navigate({ url: "1" })
    assert.deepStrictEqual(seen, [])
    yield* Page.navigate({ url: "1" })
    assert.deepStrictEqual(seen, [1])
  }).pipe(Effect.scoped, chrome))
