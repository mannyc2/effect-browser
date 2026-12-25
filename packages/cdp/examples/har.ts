/** Every request that a page makes while something goes on, with those of its frames from other sites and its workers. */
import { Cdp, Network, type Protocol } from "@effect-browser/cdp"
import { Effect, Stream } from "effect"

export interface Entry {
  readonly url: string
  readonly method: string
  readonly startedAt: number
  status?: number
  type?: string
  bytes?: number
  failed?: string
}

export const har = Effect.fnUntraced(function*<A, E, R>(during: Effect.Effect<A, E, R>) {
  const entries: Array<Entry> = []
  // For every session: a page asks for its worker's script, and the worker hears the answer.
  const open = new Map<string, Entry>()
  const more = (id: string, known: Partial<Entry>) => Object.assign(open.get(id) ?? {}, known)
  const answer = ({ mimeType, status }: Protocol.Network.Response) => ({ status, type: mimeType })
  /** Runs on the session of the page, and again on that of each frame and worker. */
  const record = Effect.gen(function*() {
    const seen = yield* Cdp.subscribe(
      Cdp.anyOf(Network.requestWillBeSent, Network.responseReceived, Network.loadingFinished, Network.loadingFailed)
    )
    yield* Network.enable()
    yield* Effect.forkScoped(Stream.runForEach(Stream.fromQueue(seen), ({ method, params }) =>
      Effect.sync(() => {
        const id = params.requestId
        switch (method) {
          case "Network.requestWillBeSent": {
            const { redirectResponse, request, wallTime } = params
            if (redirectResponse !== undefined) more(id, answer(redirectResponse)) // the next hop has the same id
            const entry = { url: request.url, method: request.method, startedAt: wallTime }
            open.set(id, entry)
            return entries.push(entry)
          }
          case "Network.responseReceived":
            return more(id, answer(params.response))
          case "Network.loadingFinished":
            return more(id, { bytes: params.encodedDataLength })
          case "Network.loadingFailed":
            return more(id, { failed: params.errorText })
        }
      })))
  })
  yield* record
  yield* Cdp.forEachTarget(() => record)
  yield* during
  return entries
}, Effect.scoped)
