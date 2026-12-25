/** Times one library over one connection: `client.ts <library> <address>`. */
import { Cdp, Network, Runtime } from "@effect-browser/cdp"
import { NodeWS } from "@effect/platform-node"
import CRI from "chrome-remote-interface"
import { Effect, Layer, Queue, Scope } from "effect"
import { Connection } from "puppeteer-core/internal/cdp/Connection.js"
import { NodeWebSocketTransport } from "puppeteer-core/internal/node/NodeWebSocketTransport.js"

export const events = 100_000
/** What each library is asked to do. Each part gives a promise once it is done. */
interface Client {
  readonly oneByOne: (times: number) => Promise<unknown>
  readonly atOnce: (times: number, each: number) => Promise<unknown>
  /** Until each event reached the program. */
  readonly events: () => Promise<unknown>
  readonly big: () => Promise<unknown>
}
const byPromise = (
  evaluate: (expression: string) => Promise<unknown>,
  onEvent: (listener: () => void) => void
): Client => ({
  oneByOne: async (times) => {
    for (let i = 0; i < times; i++) await evaluate("1")
  },
  atOnce: async (times, each) => {
    for (let i = 0; i < times; i++) await Promise.all(Array.from({ length: each }, () => evaluate("1")))
  },
  events: () => {
    let seen = 0
    return new Promise((done) => {
      onEvent(() => ++seen === events ? done(undefined) : undefined)
      void evaluate(`${events} events`)
    })
  },
  big: () => evaluate("big")
})

const evaluate = (expression: string) => Runtime.evaluate({ expression })
const libraries: Record<string, (url: string) => Promise<Client>> = {
  "@effect-browser/cdp": async (url) => {
    const connecting = Cdp.layerWebSocket(url).pipe(Layer.provide(NodeWS.layerWebSocketConstructor))
    const context = await Effect.runPromise(
      Effect.flatMap(Effect.scope, (scope) => Layer.buildWithScope(connecting, scope)).pipe(
        Effect.provideService(Scope.Scope, Scope.makeUnsafe())
      )
    )
    const run = <A, E>(effect: Effect.Effect<A, E, Cdp.Session>) => Effect.runPromiseWith(context)(effect)
    return {
      oneByOne: (times) => run(Effect.repeat(evaluate("1"), { times: times - 1 })),
      atOnce: (times, each) =>
        run(Effect.repeat(
          Effect.forEach(Array.from({ length: each }), () => evaluate("1"), { concurrency: each, discard: true }),
          { times: times - 1 }
        )),
      events: () =>
        run(Effect.scoped(Effect.gen(function*() {
          const all = yield* Cdp.subscribe(Network.dataReceived)
          yield* Effect.forkScoped(evaluate(`${events} events`), { startImmediately: true })
          let seen = 0
          while (seen < events) seen += (yield* Queue.takeAll(all)).length
        }))),
      big: () => run(evaluate("big"))
    }
  },
  "chrome-remote-interface": async (url) => {
    const client = await CRI({ target: url, local: true })
    return byPromise(
      (expression) => client.Runtime.evaluate({ expression }),
      (listener) => client.on("Network.dataReceived", listener)
    )
  },
  "puppeteer-core": async (url) => {
    const quiet = () => undefined
    const transport = await NodeWebSocketTransport.create(url, undefined, quiet)
    const connection = new Connection(url, transport, undefined, undefined, undefined, undefined, quiet)
    return byPromise(
      (expression) => connection.send("Runtime.evaluate", { expression }),
      (listener) => connection.on("Network.dataReceived", listener)
    )
  }
}

const [, , library = "", url = ""] = process.argv
const client = await libraries[library]?.(url)
if (client === undefined) throw new Error(`no such library: ${library}`)
const timed = async (part: () => Promise<unknown>) => {
  const began = performance.now()
  await part()
  return performance.now() - began
}
// Once to warm up, then for the record.
await client.oneByOne(2000)
await client.atOnce(30, 100)
await client.big()
console.log(JSON.stringify([
  await timed(() => client.oneByOne(5000)) / 5000 * 1000,
  await timed(() => client.atOnce(100, 100)) / 100,
  await timed(client.events),
  await timed(client.big)
]))
process.exit(0)
