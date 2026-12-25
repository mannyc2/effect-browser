/** Records a real Chrome for `examples/title.test.ts`. */
import { Cdp, TestCdp } from "@effect-browser/cdp"
import { NodeServices } from "@effect/platform-node"
import { Effect, Layer } from "effect"
import { fileURLToPath } from "node:url"
import { title } from "../examples/title.ts"
import { piped } from "./chrome.ts"

const recorder = TestCdp.layerRecorder(fileURLToPath(new URL("../examples/title.recording.txt", import.meta.url)))
await Effect.runPromise(
  title("data:text/html,<title>Hello</title>").pipe(
    Effect.provide(Cdp.layerTab.pipe(Layer.provide(piped), Layer.provide(recorder), Layer.provide(NodeServices.layer)))
  )
)
