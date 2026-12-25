/** Tests a program without a Chrome. */
import { Cdp, Page, Runtime, TestCdp } from "@effect-browser/cdp"
import { NodeServices } from "@effect/platform-node"
import { assert, it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { fileURLToPath } from "node:url"
import { title } from "./title.ts"

// Over a script: how each command is answered, and what Chrome tells before that.
const scripted = TestCdp.layer([
  TestCdp.reply(Page.navigate, () => Effect.as(TestCdp.emit(Page.loadEventFired, { timestamp: 1 }), { frameId: "1" })),
  TestCdp.reply(Runtime.evaluate, () => Effect.succeed({ result: { type: "string", value: "Hello" } }))
])
it.effect("reads the title once the page has loaded", () =>
  Effect.gen(function*() {
    assert.strictEqual(yield* title("https://a.example"), "Hello")
    const methods = (yield* TestCdp.sent).map(({ method }) => method)
    assert.deepStrictEqual(methods, ["Page.enable", "Page.navigate", "Runtime.evaluate", "Page.disable"])
  }).pipe(Effect.provide(scripted)))

// Over the recording of a real Chrome, made with `TestCdp.layerRecorder`.
const recorded = Cdp.layerTab.pipe(
  Layer.provide(TestCdp.layerPlayback(fileURLToPath(new URL("title.recording.txt", import.meta.url)))),
  Layer.provide(NodeServices.layer)
)
it.effect("reads the title of a real page", () =>
  Effect.gen(function*() {
    assert.strictEqual(yield* title("data:text/html,<title>Hello</title>"), "Hello")
  }).pipe(Effect.provide(recorded)))
