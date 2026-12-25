/** The title of a page in a browser that somebody else runs, which wants a key in a header. */
import { Cdp } from "@effect-browser/cdp"
import { NodeRuntime, NodeSocket } from "@effect/platform-node"
import { Config, Console, Effect, Layer } from "effect"
import { title } from "./title.ts"

const hosted = Layer.unwrap(Effect.gen(function*() {
  const url = yield* Config.Redacted("BROWSER_URL") // wss://…
  const key = yield* Config.Redacted("BROWSER_KEY")
  return Cdp.layerWebSocket(url, { headers: { authorization: key } })
}))

title("https://example.com").pipe(
  Effect.flatMap(Console.log),
  Effect.provide(Cdp.layerTab.pipe(Layer.provide(hosted), Layer.provide(NodeSocket.layerWebSocketConstructor))),
  NodeRuntime.runMain
)
