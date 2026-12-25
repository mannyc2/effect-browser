/** Promise 7: it runs wherever Effect has a socket, finds the address itself, and speaks over Chrome's pipe. */
import { Browser, Cdp } from "@effect-browser/cdp"
import { NodeHttpServer, NodeServices, NodeSocket } from "@effect/platform-node"
import { assert, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as Formatter from "effect/Formatter"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpServer from "effect/http/HttpServer"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import * as ChildProcess from "effect/process/ChildProcess"
import * as Redacted from "effect/Redacted"
import * as Socket from "effect/socket/Socket"
import * as String from "effect/String"

const clients = Layer.merge(FetchHttpClient.layer, NodeSocket.layerWebSocketConstructor)

/**
 * Something that listens like a Chrome or a Node program, and names whoever connects as its product. In front of a hosted
 * browser there may be a path, and a key that is wanted each time.
 */
const listening = Effect.fnUntraced(function*(kind: "Chrome" | "Node", { key = "", path = "" } = {}) {
  const server = yield* HttpServer.HttpServer
  const address = `http://127.0.0.1:${server.address._tag === "UnixPathAddress" ? 0 : server.address.port}`
  const target = { webSocketDebuggerUrl: `${String.replace(address, "http", "ws")}/session` }
  yield* server.serve(Effect.gen(function*() {
    const { headers, upgrade, url } = yield* HttpServerRequest.HttpServerRequest
    const who = headers["x-key"] ?? headers["authorization"] ?? "nobody"
    if (url === `${path}/json/version${key}`) {
      return HttpServerResponse.jsonUnsafe(kind === "Chrome" ? target : { Browser: "node.js", who })
    }
    if (url === `${path}/json/list${key}`) return HttpServerResponse.jsonUnsafe([target])
    if (url !== `/session${key}`) return HttpServerResponse.empty({ status: 401 })
    const socket = yield* upgrade
    const { pull } = yield* socket.reader
    const { write } = yield* socket.writer
    yield* pull
    yield* write(`{"id":1,"result":{"product":"${who}"}}`)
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
it.live("gives a hosted browser the path, the key, the user and the password of its address each time", () =>
  Effect.gen(function*() {
    const address = yield* listening("Chrome", { path: "/browsers/1", key: "?token=secret" })
    const all = Redacted.make(`${String.replace(address, "//", "//ada:p%40ss@")}/browsers/1/?token=secret`)
    const { product } = yield* Effect.provide(Browser.getVersion(), Cdp.layerHttp(all))
    assert.strictEqual(product, `Basic ${Base64.encode("ada:p@ss")}`)
    const wrong = Cdp.layerHttp(`${address}/browsers/1?token=wrong`)
    const why = yield* Effect.flip(Effect.provide(Browser.getVersion(), wrong))
    assert.match(why.message, /401/)
  }).pipe(Effect.scoped, Effect.provide(clients), served))
it.live("goes to a WebSocket directly, whose address may be a secret", () =>
  Effect.gen(function*() {
    const address = yield* listening("Chrome", { key: "?key=secret" })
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
  }).pipe(Effect.provide(clients)))
it.live("shows no more of an address than the host, however it fails", () =>
  Effect.gen(function*() {
    const throws = Layer.succeed(Socket.WebSocketConstructor, (url: string) => {
      throw new SyntaxError(`This is no address: '${url}'`)
    })
    const failing = Effect.fnUntraced(function*(address: string) {
      const web = String.replace(address, "ws", "http")
      const connecting = [
        Cdp.layerWebSocket(address),
        Cdp.layerWebSocket(Redacted.make(address)),
        Layer.provide(Cdp.layerWebSocket(address), throws),
        Cdp.layerHttp(web),
        Cdp.layerHttp(Redacted.make(web))
      ]
      for (const nowhere of connecting) {
        const why = yield* Effect.flip(Effect.provide(Browser.getVersion(), nowhere))
        assert.notInclude(`${why.message} ${Formatter.format(why)} ${Formatter.formatJson(why)}`, "secret")
        if (String.includes(address, "//127.0.0.1:1/")) assert.include(why.message, "//127.0.0.1:1")
      }
    })
    yield* failing("ws://127.0.0.1:1/secret/?key=secret")
    // None of these is an address: a port, a scheme and two slashes are missing.
    yield* failing("ws://127.0.0.1:port/?key=secret")
    yield* failing("127.0.0.1:1/?key=secret")
    yield* failing("ws:?key=secret")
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
