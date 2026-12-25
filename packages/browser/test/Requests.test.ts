/** What the rules for requests say to Chrome, over a made-up one. */
import { Browser, Fetch, type Protocol, Target, TestCdp } from "@effect-browser/cdp"
import * as Cdp from "@effect-browser/cdp/Cdp"
import { assert, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import type * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import * as Logger from "effect/Logger"
import * as Stream from "effect/Stream"
import * as Requests from "../src/internal/chrome/requests.ts"
import { block, pass } from "../src/internal/page/requests.ts"
import { trusted } from "../src/internal/page/trusted.ts"

const quiet = Effect.repeat(Effect.yieldNow, { times: 100 })
const paused = (
  requestId: string,
  url = "https://a.example",
  resourceType: Protocol.Network.ResourceType = "Document",
  request: Partial<Protocol.Network.Request> = {}
): Protocol.Fetch.RequestPausedEvent => ({
  requestId,
  request: { url, method: "GET", headers: {}, initialPriority: "High", referrerPolicy: "origin", ...request },
  frameId: "1",
  resourceType
})
/** What became of the requests that Chrome held back, by their number. */
const answered = Effect.map(
  TestCdp.sent,
  Array.flatMap(({ method, params }) => {
    const { requestId } = trusted<{ readonly requestId?: string }>(params ?? {})
    return requestId === undefined ? [] : [`${requestId} ${method}`]
  })
)
/** A Chrome with these targets open. */
const having = (...targetInfos: Array<Protocol.Target.TargetInfo>) =>
  TestCdp.reply(Target.getTargets, () => Effect.succeed({ targetInfos }))
const target = (targetId: string, type: string, url = "https://a.example/"): Protocol.Target.TargetInfo => ({
  targetId,
  type,
  url,
  title: "",
  attached: false,
  canAccessOpener: false
})
it.effect("Chrome can hold requests back from the start on, and still can after the last rule", () =>
  Effect.gen(function*() {
    const add = yield* Requests.make()
    yield* Effect.scoped(add("*", () => Effect.succeed(block)))
    yield* quiet
    const enabled = Array.filter(yield* TestCdp.sent, ({ method }) => method === "Fetch.enable")
    const nowhere = { urlPattern: "nowhere:" }
    assert.deepStrictEqual(Array.map(enabled, ({ params }) => params), [
      { patterns: [nowhere] },
      { patterns: [nowhere, { urlPattern: "*" }] },
      { patterns: [nowhere] }
    ])
  }).pipe(Effect.scoped, Effect.provide(TestCdp.layer([having()]))))

it.effect("a rule reaches the tabs, frames and service workers that were open before", () =>
  Effect.gen(function*() {
    const add = yield* Requests.make()
    yield* add("*", () => Effect.succeed(block))
    const on = Array.flatMap(yield* TestCdp.sent, ({ method, sessionId }) =>
      method === "Fetch.enable" && sessionId !== undefined ? [sessionId] : [])
    assert.deepStrictEqual(Array.dedupe(on), ["on 1", "on 2", "on 3"])
  }).pipe(
    Effect.scoped,
    Effect.provide(TestCdp.layer([
      having(target("1", "page"), target("2", "iframe"), target("3", "service_worker"), target("4", "worker"))
    ]))
  ))

it.effect("a rule fails where a shared worker was there before", () =>
  Effect.gen(function*() {
    const add = yield* Requests.make()
    const error = yield* Effect.flip(add("*", () => Effect.succeed(block)))
    assert.match(error.message, /^Couldn't hold requests back: the shared worker \S+w\.js was there before/)
  }).pipe(
    Effect.scoped,
    Effect.provide(TestCdp.layer([having(target("1", "shared_worker", "https://a.example/w.js"))]))
  ))

it.effect("a rule fails where Chrome refuses to hold requests back", () => {
  const why = "Unknown resource type in fetch filter: 'WebSocket'"
  const no = Effect.fail(new Cdp.CommandRefused({ method: "Fetch.enable", code: -32602, why }))
  return Effect.gen(function*() {
    const add = yield* Requests.make()
    const error = yield* Effect.flip(add({ resourceType: "WebSocket" }, () => Effect.succeed(block)))
    assert.strictEqual(error.message, `Couldn't hold requests back: ${why}`)
  }).pipe(
    Effect.scoped,
    Effect.provide(TestCdp.layer([
      having(),
      TestCdp.reply(Fetch.enable, ({ patterns = [] }) => patterns.length > 1 ? no : Effect.void)
    ]))
  )
})

it.effect("what Chrome's own extensions load is no page's request, unless a page goes there", () =>
  Effect.gen(function*() {
    const add = yield* Requests.make()
    yield* add("*", () => Effect.succeed(block))
    yield* TestCdp.emit(Fetch.requestPaused, paused("1", "chrome-extension://abc/background.js", "Script"))
    yield* TestCdp.emit(Fetch.requestPaused, paused("2", "chrome-extension://abc/page.html"))
    yield* quiet
    assert.deepStrictEqual(yield* answered, ["1 Fetch.continueRequest", "2 Fetch.failRequest"])
  }).pipe(Effect.scoped, Effect.provide(TestCdp.layer([having()]))))

it.effect("the address of a site means its first page, though the slash is left out", () =>
  Effect.gen(function*() {
    const add = yield* Requests.make()
    yield* add("https://a.example", () => Effect.succeed(block))
    const { patterns } = trusted<Protocol.Fetch.EnableRequest>((yield* TestCdp.sent).at(-1)?.params)
    assert.deepStrictEqual(patterns?.at(-1), { urlPattern: "https://a.example/" })
    yield* TestCdp.emit(Fetch.requestPaused, paused("1", "https://a.example/"))
    yield* quiet
    assert.deepStrictEqual(yield* answered, ["1 Fetch.failRequest"])
  }).pipe(Effect.scoped, Effect.provide(TestCdp.layer([having()]))))

it.effect("an answer that never ends is read no longer than the browser is there", () => {
  let isOver = false
  const over = Effect.sync(() => {
    isOver = true
  })
  const endless = HttpServerResponse.stream(Stream.fromEffect(Effect.never).pipe(Stream.ensuring(over)))
  return Effect.gen(function*() {
    yield* Effect.gen(function*() {
      const add = yield* Requests.make()
      yield* add("*", () => Effect.succeed(endless))
      yield* TestCdp.emit(Fetch.requestPaused, paused("1"))
      yield* quiet
      assert.isFalse(isOver)
    }).pipe(Effect.scoped, Effect.provide(TestCdp.layer([having()])))
    yield* quiet
    assert.isTrue(isOver)
  })
})

it.effect("a request whose answer Chrome doesn't take is blocked, and the log says so", () => {
  const log: Array<string> = []
  const no = Effect.fail(new Cdp.CommandRefused({ method: "Fetch.fulfillRequest", code: -32602, why: "Invalid" }))
  const logger = Logger.make(({ message }) => log.push(String(Array.ensure(message)[0])))
  const chrome = TestCdp.layer([having(), TestCdp.reply(Fetch.fulfillRequest, () => no)])
  return Effect.gen(function*() {
    const add = yield* Requests.make()
    yield* add("*/unknown", () => Effect.succeed(HttpServerResponse.text("made up", { status: 299 })))
    yield* add("*/impossible", () => Effect.succeed(HttpServerResponse.text("made up", { status: 999 })))
    yield* TestCdp.emit(Fetch.requestPaused, paused("1", "https://a.example/unknown"))
    yield* TestCdp.emit(Fetch.requestPaused, paused("2", "https://a.example/impossible"))
    yield* quiet
    assert.sameMembers(yield* answered, ["1 Fetch.fulfillRequest", "1 Fetch.failRequest", "2 Fetch.failRequest"])
    assert.sameMembers(log, [
      "Blocked GET https://a.example/unknown, as its answer can't be given.",
      "Blocked GET https://a.example/impossible, as its answer can't be given."
    ])
  }).pipe(Effect.scoped, Effect.provide(Layer.mergeAll(chrome, Logger.layer([logger]))))
})

it.effect("what Chrome held back for a rule that is over is blocked, until Chrome has heard of that", () =>
  Effect.gen(function*() {
    const hears = yield* Deferred.make<void>()
    const version = { protocolVersion: "1.3", product: "Chrome", revision: "", userAgent: "", jsVersion: "" }
    const slow = TestCdp.reply(Browser.getVersion, () => Effect.as(Deferred.await(hears), version))
    yield* Effect.gen(function*() {
      const add = yield* Requests.make()
      yield* add("https://a.example/*", () => Effect.succeed(pass))
      yield* Effect.scoped(add("*", () => Effect.succeed(pass)))
      yield* TestCdp.emit(Fetch.requestPaused, paused("1", "https://a.example/x"))
      yield* quiet
      yield* Deferred.succeed(hears, undefined)
      yield* quiet
      yield* TestCdp.emit(Fetch.requestPaused, paused("2", "https://a.example/x"))
      yield* TestCdp.emit(Fetch.requestPaused, paused("3", "https://b.example/x"))
      yield* quiet
      const all = yield* answered
      assert.deepStrictEqual(all, ["1 Fetch.failRequest", "2 Fetch.continueRequest", "3 Fetch.failRequest"])
    }).pipe(Effect.scoped, Effect.provide(TestCdp.layer([having(), slow])))
  }))

it.effect("another site is asked itself whether it allows a request, unless a rule answers for it", () => {
  const between = (requestId: string, path: string, method: string) =>
    paused(requestId, `https://b.example/${path}`, "XHR", {
      method,
      headers: {
        Origin: "https://a.example",
        ...method === "OPTIONS" && { "Access-Control-Request-Method": "DELETE" }
      }
    })
  return Effect.gen(function*() {
    const add = yield* Requests.make()
    const made = HttpServerResponse.text("made up")
    yield* add("*/passed", () => Effect.succeed(pass))
    yield* add("*/made", () => Effect.succeed(made))
    yield* add("*/half", ({ method }) => Effect.succeed(method === "OPTIONS" ? made : pass))
    for (const path of ["passed", "made", "half"]) {
      yield* TestCdp.emit(Fetch.requestPaused, between(`may ${path}`, path, "OPTIONS"))
      yield* quiet
      yield* TestCdp.emit(Fetch.requestPaused, between(path, path, "DELETE"))
      yield* quiet
    }
    assert.deepStrictEqual(yield* answered, [
      "may passed Fetch.continueRequest",
      "passed Fetch.continueRequest",
      "may made Fetch.fulfillRequest",
      "made Fetch.fulfillRequest",
      "may half Fetch.fulfillRequest",
      "half Fetch.failRequest"
    ])
  }).pipe(Effect.scoped, Effect.provide(TestCdp.layer([having()])))
})

it.effect("what a request sends can't be read where Chrome leaves a picked file out of it", () => {
  const heard: Array<string> = []
  const reads = ({ text }: HttpServerRequest.HttpServerRequest) =>
    Effect.match(text, {
      onFailure: ({ cause }) => heard.push(String(cause)),
      onSuccess: (text) => heard.push(text)
    }).pipe(Effect.as(pass))
  const sending = (requestId: string, ...postDataEntries: Array<Protocol.Network.PostDataEntry>) =>
    paused(requestId, "https://a.example/", "Document", { method: "POST", hasPostData: true, postDataEntries })
  return Effect.gen(function*() {
    const add = yield* Requests.make()
    yield* add("*", reads)
    yield* TestCdp.emit(Fetch.requestPaused, sending("1", { bytes: "YQ==" }, { bytes: "Yg==" }))
    yield* quiet
    yield* TestCdp.emit(Fetch.requestPaused, sending("2", { bytes: "YQ==" }, {}, { bytes: "Yg==" }))
    yield* quiet
    assert.lengthOf(heard, 2)
    assert.strictEqual(heard[0], "ab")
    assert.match(heard[1] ?? "", /picked file/)
  }).pipe(Effect.scoped, Effect.provide(TestCdp.layer([having()])))
})
