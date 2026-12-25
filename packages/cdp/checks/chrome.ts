/** A Chrome for one check: the one that `CHROMIUM_PATH` names, or the installed one. */
import { Cdp } from "@effect-browser/cdp"
import { NodeServices, NodeSocket } from "@effect/platform-node"
import { Config, Effect, FileSystem, Layer, Schema, Stream } from "effect"
import { FetchHttpClient } from "effect/http"
import { ChildProcess } from "effect/process"

const command = Effect.fnUntraced(function*(...flags: ReadonlyArray<string>) {
  const path = yield* Config.String("CHROMIUM_PATH").pipe(Config.withDefault("google-chrome"))
  const profile = yield* (yield* FileSystem.FileSystem).makeTempDirectoryScoped({ prefix: "effect-cdp-" })
  return ChildProcess.make(
    path,
    [
      "--headless",
      "--site-per-process",
      "--no-first-run",
      "--mute-audio",
      `--user-data-dir=${profile}`,
      ...flags,
      "about:blank"
    ],
    { stdin: "ignore", stdout: "ignore", forceKillAfter: "2 seconds" }
  )
})

/** Over a pipe. The session is the browser's. */
export const piped = Layer.unwrap(Effect.map(command(), Cdp.layerPipe)).pipe(Layer.provide(NodeServices.layer))

class NoChrome
  extends Schema.TaggedError<NoChrome, { readonly brand: unique symbol }>()("NoChrome", { message: Schema.String })
{}
/** The HTTP address of a Chrome that others can connect to as well. */
export const listeningAt = Effect.gen(function*() {
  const chrome = yield* yield* command("--remote-debugging-port=0")
  const lines = yield* Stream.toPull(chrome.stderr.pipe(Stream.decodeText(), Stream.splitLines))
  const said: Array<string> = []
  while (true) {
    const some = yield* Effect.mapError(lines, () => new NoChrome({ message: said.join("\n") }))
    said.push(...some)
    const [, address] = /listening on ws:\/\/([^/]+)/.exec(said.join("\n")) ?? []
    if (address === undefined) continue
    yield* Effect.forkScoped(Effect.ignore(Effect.forever(lines))) // a full pipe would stop Chrome
    return `http://${address}`
  }
}).pipe(Effect.provide(NodeServices.layer))
export const clients = Layer.merge(FetchHttpClient.layer, NodeSocket.layerWebSocketConstructor)
export const listening = Layer.unwrap(Effect.map(listeningAt, (address) => Cdp.layerHttp(address))).pipe(
  Layer.provide(clients)
)
