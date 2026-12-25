/** Promise 7: it runs wherever Effect has a socket, finds the address itself, and speaks over Chrome's pipe. */
import { Browser, Cdp } from "@effect-browser/cdp"
import { NodeHttpServer, NodeServices, NodeSocket } from "@effect/platform-node"
import { assert, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Formatter from "effect/Formatter"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpServer from "effect/http/HttpServer"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import * as ChildProcess from "effect/process/ChildProcess"
import * as Redacted from "effect/Redacted"
import * as String from "effect/String"

const clients = Layer.merge(FetchHttpClient.layer, NodeSocket.layerWebSocketConstructor)

/** Something that listens like a Chrome or a Node program, and names whoever connects as its product. */
const listening = Effect.fnUntraced(function*(kind: "Chrome" | "Node") {
  const server = yield* HttpServer.HttpServer
  const address = `http://127.0.0.1:${server.address._tag === "UnixPathAddress" ? 0 : server.address.port}`
  const target = { webSocketDebuggerUrl: `${String.replace(address, "http", "ws")}/session` }
  yield* server.serve(Effect.gen(function*() {
    const { headers, upgrade, url } = yield* HttpServerRequest.HttpServerRequest
    const key = headers["x-key"] ?? "nobody"
    if (url === "/json/version") {
      return HttpServerResponse.jsonUnsafe(kind === "Chrome" ? target : { Browser: "node.js", key })
    }
    if (url === "/json/list") return HttpServerResponse.jsonUnsafe([target])
    const socket = yield* upgrade
    const { pull } = yield* socket.reader
    const { write } = yield* socket.writer
    yield* pull
    yield* write(`{"id":1,"result":{"product":"${key}"}}`)
    yield* Effect.ignore(Effect.forever(pull))
    return HttpServerResponse.empty()
  }))
  return address
})
const served = Effect.provide(NodeHttpServer.layerTest)

for (const kind of ["Chrome", "Node"] as const) {
  it.live(`finds the socket of a ${kind} that listens, and sends it the headers`, () =>
    Effect.gen(function*() {
      const address = yield* listening(kind)
      const connecting = Cdp.layerHttp(`${address}/`, { headers: { "x-key": Redacted.make("me") } })
      const { product } = yield* Effect.provide(Browser.getVersion(), connecting)
      assert.strictEqual(product, "me")
    }).pipe(Effect.scoped, Effect.provide(clients), served))
}
it.live("goes to a WebSocket directly, whose address may be a secret", () =>
  Effect.gen(function*() {
    const address = yield* listening("Chrome")
    const secret = Redacted.make(`${String.replace(address, "http", "ws")}/session?key=secret`)
    const { product } = yield* Effect.provide(Browser.getVersion(), Cdp.layerWebSocket(secret))
    assert.strictEqual(product, "nobody")
  }).pipe(Effect.scoped, Effect.provide(clients), served))
it.live("says so where nothing listens", () =>
  Effect.gen(function*() {
    for (const nowhere of [Cdp.layerHttp("http://127.0.0.1:1"), Cdp.layerWebSocket("ws://127.0.0.1:1")]) {
      const why = yield* Effect.flip(Effect.provide(Browser.getVersion(), nowhere))
      assert.match(why.message, /^There is no connection to Chrome: .+/)
    }
    const hidden = Cdp.layerWebSocket(Redacted.make("ws://127.0.0.1:1/?key=secret"))
    assert.notInclude(Formatter.format(yield* Effect.flip(Effect.provide(Browser.getVersion(), hidden))), "secret")
  }).pipe(Effect.provide(clients)))

/** Answers each command over the pipe in pieces of a few bytes, which cut messages and letters anywhere, and then ends. */
const piping = `
const { createReadStream, writeSync } = require("node:fs")
let rest = ""
let writing = Promise.resolve()
const write = async (piece) => {
  writeSync(4, piece)
  await new Promise((done) => setTimeout(done, 1))
}
createReadStream("", { fd: 3 }).on("data", (some) => {
  const commands = (rest + some).split("\\0")
  rest = commands.pop()
  for (const command of commands) {
    const { id } = JSON.parse(command)
    const product = process.argv.at(-1) + " é€😀 ".repeat(id)
    const all = Buffer.from(JSON.stringify({ id, result: { product } }) + "\\0")
    for (let at = 0; at < all.length; at += 9) writing = writing.then(() => write(all.subarray(at, at + 9)))
    if (id === 3) writing.then(() => process.kill(process.pid, "SIGKILL"))
  }
})`
it.live("speaks over the pipe of a Chrome that it starts, until that ends", () =>
  Effect.gen(function*() {
    const products = yield* Effect.all([Browser.getVersion(), Browser.getVersion(), Browser.getVersion()], {
      concurrency: 3
    })
    assert.deepStrictEqual(
      Array.map(products, ({ product }) => product),
      Array.makeBy(3, (n) => `--remote-debugging-pipe${String.repeat(" é€😀 ", n + 1)}`)
    )
    assert.strictEqual((yield* Effect.flip(Cdp.ended)).because, "lost")
  }).pipe(
    Effect.provide(
      Layer.provide(Cdp.layerPipe(ChildProcess.make(process.execPath, ["-e", piping, "--"])), NodeServices.layer)
    )
  ))
