/** Promise 5: what was switched on is switched off, once nobody needs it. */
import { Cdp, Emulation, Fetch, Inspector, Network, Profiler, TestCdp, Tracing } from "@effect-browser/cdp"
import { assert, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Scope from "effect/Scope"
import * as String from "effect/String"
import { heard, lines } from "./targets.ts"

const chrome = Effect.provide(TestCdp.layer([
  TestCdp.reply(Profiler.startPreciseCoverage, () => Effect.succeed({ timestamp: 1 }))
]))
/** Runs something in a scope of its own, and gives what closes that. */
const part = Effect.fnUntraced(function*<A, E, R>(effect: Effect.Effect<A, E, R>) {
  const scope = yield* Scope.make()
  yield* Effect.provideService(effect, Scope.Scope, scope)
  return { done: Scope.close(scope, Exit.void) }
})
const sent = Effect.map(
  TestCdp.sent,
  Array.map(({ method, params }) => [method, params])
)

it.effect("a domain stays on until the last part that uses it is done", () =>
  Effect.gen(function*() {
    const one = yield* part(Network.enable())
    const two = yield* part(Network.enable())
    yield* one.done
    yield* heard
    assert.deepStrictEqual(yield* lines, ["Network.enable", "Network.enable", "Page.bringToFront"])
    yield* two.done
    yield* heard
    assert.strictEqual((yield* lines).at(-2), "Network.disable")
  }).pipe(chrome))
it.effect("each part gets at least what it asked for, and no more is kept than is still asked for", () =>
  Effect.gen(function*() {
    const images = yield* part(Fetch.enable({ patterns: [{ urlPattern: "*.png" }] }))
    const scripts = yield* part(Fetch.enable({ patterns: [{ urlPattern: "*.js" }], handleAuthRequests: true }))
    const all = yield* part(Fetch.enable())
    yield* all.done
    yield* scripts.done
    yield* images.done
    yield* heard
    const [png, js] = [{ urlPattern: "*.png" }, { urlPattern: "*.js" }]
    assert.deepStrictEqual((yield* sent).slice(0, -1), [
      ["Fetch.enable", { patterns: [png] }],
      ["Fetch.enable", { patterns: [png, js], handleAuthRequests: true }],
      ["Fetch.enable", { handleAuthRequests: true }],
      ["Fetch.enable", { patterns: [png, js], handleAuthRequests: true }],
      ["Fetch.enable", { patterns: [png] }],
      // Not `Fetch.disable`, which would lose the requests that are paused.
      ["Fetch.enable", { patterns: [] }]
    ])
  }).pipe(chrome))
it.effect("sizes grow to the largest", () =>
  Effect.gen(function*() {
    yield* Network.enable({ maxPostDataSize: 5 })
    yield* Network.enable({ maxPostDataSize: 2 })
    assert.deepStrictEqual((yield* sent).at(-1), ["Network.enable", { maxPostDataSize: 5 }])
  }).pipe(Effect.scoped, chrome))
it.effect("what begins with start ends with stop, and what has no end needs no scope", () =>
  Effect.gen(function*() {
    yield* Effect.scoped(Profiler.startPreciseCoverage())
    // What these give at their end is lost if the program doesn't ask for it, but they do end.
    yield* Effect.scoped(Profiler.start())
    yield* Effect.scoped(Tracing.start())
    yield* Emulation.setTouchEmulationEnabled({ enabled: true })
    assert.deepStrictEqual(yield* lines, [
      "Profiler.startPreciseCoverage",
      "Profiler.stopPreciseCoverage",
      "Profiler.start",
      "Profiler.stop",
      "Tracing.start",
      "Tracing.end",
      "Emulation.setTouchEmulationEnabled"
    ])
  }).pipe(chrome))
it.effect("a session that is over is told nothing any more, and sessions don't share switches", () =>
  Effect.gen(function*() {
    const [one, two] = [yield* Cdp.attach("one"), yield* Cdp.attach("two")]
    const [onOne, onTwo] = [
      yield* part(Effect.provideService(Network.enable(), Cdp.Session, one)),
      yield* part(Effect.provideService(Network.enable(), Cdp.Session, two))
    ]
    yield* TestCdp.emit(Inspector.detached, { reason: "replaced_with_devtools" }, "on one")
    yield* heard
    yield* onOne.done
    yield* onTwo.done
    yield* heard
    assert.deepStrictEqual(Array.filter(yield* lines, String.startsWith("Network.")), [
      "Network.enable @ on one",
      "Network.enable @ on two",
      "Network.disable @ on two"
    ])
  }).pipe(Effect.scoped, chrome))
it.effect("what is on in a tab that crashed is switched off, as Chrome keeps it on for when the tab is loaded again", () =>
  Effect.gen(function*() {
    const tab = yield* Cdp.attach("tab")
    const network = yield* part(Effect.provideService(Network.enable(), Cdp.Session, tab))
    yield* TestCdp.emit(Inspector.targetCrashed, undefined, "on tab")
    yield* heard
    yield* network.done
    assert.strictEqual((yield* lines).at(-1), "Network.disable @ on tab")
  }).pipe(Effect.scoped, chrome))
it.effect("what Chrome refuses to switch on isn't asked for again with what others want", () =>
  Effect.gen(function*() {
    yield* Effect.flip(Fetch.enable({ patterns: [{ urlPattern: "bad" }] }))
    yield* Fetch.enable({ patterns: [{ urlPattern: "*" }] })
    assert.deepStrictEqual((yield* sent).at(-1), ["Fetch.enable", { patterns: [{ urlPattern: "*" }] }])
  }).pipe(
    Effect.scoped,
    Effect.provide(TestCdp.layer([
      TestCdp.reply(Fetch.enable, ({ patterns = [] }) =>
        Array.some(patterns, ({ urlPattern }) => urlPattern === "bad")
          ? Effect.fail(new Cdp.CommandRefused({ method: "", code: -32602, why: "Bad." }))
          : Effect.void)
    ]))
  ))
