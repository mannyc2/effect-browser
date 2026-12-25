/** Promise 8: a program is tested without a Chrome, over a script or over what a real one said. */
import { Cdp, Inspector, Page, Runtime, Target, TestCdp } from "@effect-browser/cdp"
import { NodeServices } from "@effect/platform-node"
import { assert, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Queue from "effect/Queue"

const chrome = TestCdp.layer([
  TestCdp.reply(Page.navigate, () => Effect.as(TestCdp.emit(Page.loadEventFired, { timestamp: 1 }), { frameId: "1" })),
  TestCdp.reply(Runtime.evaluate, ({ expression }) => Effect.succeed({ result: { type: "string", value: expression } }))
])
const evaluate = (expression: string) => Effect.map(Runtime.evaluate({ expression }), ({ result }) => `${result.value}`)
const program = Effect.scoped(Effect.gen(function*() {
  const loads = yield* Cdp.subscribe(Page.loadEventFired)
  const before = yield* evaluate("before")
  // Nobody has loaded a page yet, so nothing has been told.
  assert.strictEqual(yield* Queue.size(loads), 0)
  yield* Page.navigate({ url: "https://a.example" })
  return [before, (yield* Queue.take(loads)).timestamp, yield* evaluate("after")]
}))

it.effect("a program that opens a tab runs over a script, which tells of the tab", () =>
  Effect.gen(function*() {
    const inTab = Effect.provide(Cdp.layerTab)
    // What the reply tells before its answer is told on the tab, where the page was asked for.
    assert.deepStrictEqual(yield* inTab(program), ["before", 1, "after"])
    const crash = TestCdp.emit(Inspector.targetCrashed, undefined, "on tab 2")
    const failure = yield* inTab(Effect.andThen(crash, Effect.flip(program)))
    assert.deepInclude(failure, { _tag: "SessionEnded", because: "crashed" })
    const { targetId } = yield* Target.createTarget({ url: "about:blank" })
    const { ended } = yield* Cdp.attach(targetId)
    yield* Target.closeTarget({ targetId })
    assert.strictEqual((yield* Effect.flip(ended)).because, "closed")
  }).pipe(Effect.scoped, Effect.provide(chrome)))

it.live("a recording gives the program what Chrome gave it, and nothing else", () =>
  Effect.gen(function*() {
    const path = yield* (yield* FileSystem.FileSystem).makeTempFileScoped()
    const recording = Layer.provide(chrome, TestCdp.layerRecorder(path))
    assert.deepStrictEqual(yield* Effect.provide(program, recording), ["before", 1, "after"])
    const playback = Effect.provide(TestCdp.layerPlayback(path))
    assert.deepStrictEqual(yield* playback(program), ["before", 1, "after"])
    yield* playback(Effect.gen(function*() {
      const { message } = yield* Effect.flip(evaluate("else"))
      assert.include(message, "The recording has no Runtime.evaluate with these parameters.")
      yield* program
      assert.strictEqual((yield* Effect.flip(Cdp.ended)).because, "lost")
    }))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)))
