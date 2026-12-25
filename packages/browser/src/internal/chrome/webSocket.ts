/** The way to a browser that runs already: the platform's own WebSocket, but on Node without compression. */
import * as Layer from "effect/Layer"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Socket from "effect/socket/Socket"
import { trusted } from "../page/trusted.ts"

/** What sends all requests of a Node program. Its `fetch` and its `WebSocket` keep it under this name. */
interface Dispatcher {
  readonly dispatch: (request: { readonly headers: Readonly<Record<string, string>> }, handler: unknown) => boolean
}
const dispatcher: unique symbol = /*#__PURE__*/ Symbol.for("undici.globalDispatcher.1")

/**
 * Node ends a connection at a compressed message that holds more than 4 MB, as a large picture does, or what a script gives back.
 * It has no switch for that, so the browser isn't told that the messages could be compressed.
 */
const uncompressed = (own: Dispatcher): Dispatcher => ({
  dispatch: (request, handler) =>
    own.dispatch({ ...request, headers: Record.remove(request.headers, "sec-websocket-extensions") }, handler)
})

export const layer: Layer.Layer<Socket.WebSocketConstructor> = /*#__PURE__*/ Layer.succeed(
  Socket.WebSocketConstructor,
  /*#__PURE__*/ Socket.WebSocketConstructor.of((url, options) => {
    const { WebSocket } = globalThis // which Node loads only now, and the dispatcher with it
    const own = trusted<{ readonly [dispatcher]?: Dispatcher }>(globalThis)[dispatcher]
    const headers = Predicate.hasProperty(options, "headers") ? options.headers : undefined
    if (own === undefined && headers === undefined) return new WebSocket(url)
    // Node and Bun take more here than a browser's WebSocket does.
    const more = { ...(own && { dispatcher: uncompressed(own) }), ...(headers !== undefined && { headers }) }
    return new WebSocket(url, trusted<Array<string>>(more))
  })
)
