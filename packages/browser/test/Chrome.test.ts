/** What a tab and the rules say to Chrome, over a made-up one. */
import { Fetch, Page, type Protocol, TestCdp } from "@effect-browser/cdp"
import * as Cdp from "@effect-browser/cdp/Cdp"
import { assert, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Stream from "effect/Stream"
import * as Pictures from "../src/internal/chrome/pictures.ts"
import * as Requests from "../src/internal/chrome/requests.ts"
import { block } from "../src/internal/page/requests.ts"

const asked = Effect.map(TestCdp.sent, Array.map(({ method }) => method))
const paused = (
  requestId: string,
  url = "https://a.example",
  resourceType: Protocol.Network.ResourceType = "Document"
): Protocol.Fetch.RequestPausedEvent => ({
  requestId,
  request: { url, method: "GET", headers: {}, initialPriority: "High", referrerPolicy: "origin" },
  frameId: "1",
  resourceType
})
const quiet = Effect.repeat(Effect.yieldNow, { times: 100 })

it.live("live pictures can be given up, though Chrome answers nothing while a page is on its way", () =>
  Effect.gen(function*() {
    const { screencast } = yield* Pictures.make(Effect.void)
    yield* screencast.pipe(Stream.runDrain, Effect.timeoutOption("30 millis"))
    assert.deepStrictEqual(yield* asked, ["Page.startScreencast", "Page.stopScreencast"])
  }).pipe(
    Effect.scoped,
    Effect.provide(TestCdp.layer([TestCdp.reply(Page.startScreencast, () => Effect.never)]))
  ))

it.effect("the end of the last rule loses no request that is under way", () =>
  Effect.gen(function*() {
    const add = yield* Requests.make
    yield* Effect.scoped(add("*", () => Effect.succeed(block)))
    const sent = Array.map(yield* TestCdp.sent, ({ method, params }) => [method, params])
    assert.deepStrictEqual(sent, [
      ["Fetch.enable", { patterns: [{ urlPattern: "*" }] }],
      ["Fetch.enable", { patterns: [] }]
    ])
  }).pipe(Effect.scoped, Effect.provide(TestCdp.layer([]))))

it.effect("what Chrome's own extensions load is no page's request, unless a page goes there", () =>
  Effect.gen(function*() {
    const add = yield* Requests.make
    yield* add("*", () => Effect.succeed(block))
    yield* TestCdp.emit(Fetch.requestPaused, paused("1", "chrome-extension://abc/background.js", "Script"))
    yield* TestCdp.emit(Fetch.requestPaused, paused("2", "chrome-extension://abc/page.html"))
    yield* quiet
    assert.deepStrictEqual(yield* asked, ["Fetch.enable", "Fetch.continueRequest", "Fetch.failRequest"])
  }).pipe(Effect.scoped, Effect.provide(TestCdp.layer([]))))

it.effect("a request whose answer Chrome doesn't take is blocked, and one without a rule goes on", () =>
  Effect.gen(function*() {
    const add = yield* Requests.make
    yield* TestCdp.emit(Fetch.requestPaused, paused("1"))
    yield* quiet
    yield* add("*", () => Effect.succeed(HttpServerResponse.text("made up")))
    yield* TestCdp.emit(Fetch.requestPaused, paused("2"))
    yield* quiet
    assert.deepStrictEqual(yield* asked, [
      "Fetch.continueRequest",
      "Fetch.enable",
      "Fetch.fulfillRequest",
      "Fetch.failRequest"
    ])
  }).pipe(
    Effect.scoped,
    Effect.provide(TestCdp.layer([
      TestCdp.reply(
        Fetch.fulfillRequest,
        () => Effect.fail(new Cdp.CommandRefused({ method: "Fetch.fulfillRequest", code: -32602, why: "Invalid" }))
      )
    ]))
  ))
