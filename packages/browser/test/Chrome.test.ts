/** What a tab and the rules say to Chrome, over a made-up one. */
import { Browser, Debugger, Fetch, Input, Page, type Protocol, Runtime, Target, TestCdp } from "@effect-browser/cdp"
import * as Cdp from "@effect-browser/cdp/Cdp"
import { assert, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as DateTime from "effect/DateTime"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import type * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import * as Logger from "effect/Logger"
import * as Queue from "effect/Queue"
import * as Stream from "effect/Stream"
import * as TestClock from "effect/testing/TestClock"
import { make } from "../src/internal/chrome/chrome.ts"
import * as Document from "../src/internal/chrome/document.ts"
import * as Pictures from "../src/internal/chrome/pictures.ts"
import * as Requests from "../src/internal/chrome/requests.ts"
import { here } from "../src/internal/chrome/session.ts"
import { block, pass } from "../src/internal/page/requests.ts"
import { trusted } from "../src/internal/page/trusted.ts"
import { PageGone } from "../src/PageError.ts"

const asked = Effect.map(TestCdp.sent, Array.map(({ method }) => method))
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
const quiet = Effect.repeat(Effect.yieldNow, { times: 100 })

/** What the pictures ask of a document. Another takes its place after `goes`. */
const document = (goes: Effect.Effect<void> = Effect.never) => ({
  ask: () => Effect.succeed(trusted<never>({ box: { x: 0, y: 0, width: 4, height: 3 }, ratio: 1 })),
  begun: goes
})
/** A live picture that Chrome's clock says was shown at this second. */
const pictureAt = (timestamp: number, data = "/9g=") =>
  TestCdp.emit(Page.screencastFrame, {
    data,
    metadata: {
      timestamp,
      deviceWidth: 4,
      deviceHeight: 3,
      offsetTop: 0,
      pageScaleFactor: 1,
      scrollOffsetX: 0,
      scrollOffsetY: 0
    },
    sessionId: 1
  })

it.live("live pictures can be given up, though Chrome answers nothing while a page is on its way", () =>
  Effect.gen(function*() {
    const { screencast } = yield* Pictures.make(document(), Effect.void)
    yield* screencast.pipe(Stream.runDrain, Effect.timeoutOption("30 millis"))
    assert.deepStrictEqual(yield* asked, ["Page.startScreencast", "Page.stopScreencast"])
  }).pipe(
    Effect.scoped,
    Effect.provide(TestCdp.layer([
      TestCdp.reply(Page.startScreencast, () => Effect.never),
      TestCdp.reply(Page.stopScreencast, () => Effect.never)
    ]))
  ))

it.effect("live pictures are on the program's clock, however late each one comes", () =>
  Effect.gen(function*() {
    const { screencast } = yield* Pictures.make(document(), Effect.void)
    const seen = yield* Queue.unbounded<number>()
    yield* screencast.pipe(
      Stream.runForEach(({ shownAt }) => Queue.offer(seen, DateTime.toEpochMillis(shownAt))),
      Effect.forkScoped({ startImmediately: true })
    )
    /** Chrome's clock is years behind. */
    const shows = Effect.fnUntraced(function*(at: number, late: number) {
      yield* TestClock.setTime(1e12 + at + late)
      yield* pictureAt(at / 1000)
      return (yield* Queue.take(seen)) - 1e12
    })
    assert.deepStrictEqual([yield* shows(100, 90), yield* shows(200, 20), yield* shows(300, 300)], [190, 220, 320])
    // Chrome's clock is set back by a tenth of a second, and nothing is known of it any more.
    assert.strictEqual(yield* shows(200, 500), 700)
  }).pipe(Effect.scoped, Effect.provide(TestCdp.layer([]))))

it.live("asks for a picture again where the page has drawn nothing yet, or went away meanwhile", () => {
  const answers = [
    Effect.fail(new Cdp.CommandRefused({ method: "", code: -32000, why: "Unable to capture screenshot" })),
    Effect.never
  ]
  return Effect.gen(function*() {
    const { screenshot } = yield* Pictures.make(document(Effect.sleep("60 millis")), Effect.void)
    const { data } = yield* screenshot(undefined, 1)
    assert.deepStrictEqual([data.length, (yield* asked).length], [2, 3])
  }).pipe(
    Effect.scoped,
    Effect.provide(TestCdp.layer([
      TestCdp.reply(Page.captureScreenshot, () => answers.shift() ?? Effect.succeed({ data: "/9g=" }))
    ])),
    Effect.timeout("2 seconds")
  )
})

it.effect("a page is still once Chrome has no other picture of it, though no live one ever comes", () => {
  const taken = ["/9g=", "/9k="]
  return Effect.gen(function*() {
    const { still } = yield* Pictures.make(document(), Effect.void)
    let isStill = false
    yield* still.pipe(
      Effect.andThen(Effect.sync(() => {
        isStill = true
      })),
      Effect.forkScoped({ startImmediately: true })
    )
    yield* quiet
    yield* TestClock.adjust("500 millis")
    yield* quiet
    const before = isStill
    yield* TestClock.adjust("500 millis")
    yield* quiet
    assert.deepStrictEqual([before, isStill], [false, true])
  }).pipe(
    Effect.scoped,
    Effect.provide(TestCdp.layer([
      TestCdp.reply(Page.captureScreenshot, () => Effect.sync(() => ({ data: taken.shift() ?? "/9k=" })))
    ]))
  )
})

it.effect("a page is still though a live picture comes late, but not where one shows what came in between", () =>
  Effect.gen(function*() {
    const { screencast, still } = yield* Pictures.make(document(), Effect.void)
    yield* Effect.forkScoped(Stream.runDrain(screencast), { startImmediately: true })
    yield* TestClock.setTime(1000)
    yield* quiet
    yield* pictureAt(1)
    yield* TestClock.adjust("500 millis")
    const ends = Effect.forkScoped(Effect.andThen(still, Clock.currentTimeMillis), { startImmediately: true })
    const passes = (time: number) => Effect.andThen(TestClock.adjust(time), quiet)
    const late = yield* ends
    yield* quiet
    yield* pictureAt(1.2, "/9k=")
    yield* passes(500)
    const moved = yield* ends
    yield* passes(100)
    yield* pictureAt(2.1)
    yield* quiet
    yield* passes(400)
    yield* passes(500)
    assert.deepStrictEqual([yield* Fiber.join(late), yield* Fiber.join(moved)], [2000, 3000])
  }).pipe(
    Effect.scoped,
    Effect.provide(TestCdp.layer([TestCdp.reply(Page.captureScreenshot, () => Effect.succeed({ data: "/9k=" }))]))
  ))

it.effect("a page whose browser is lost isn't still", () =>
  Effect.gen(function*() {
    const { still } = yield* Pictures.make(document(), Effect.void)
    const waiting = yield* Effect.forkScoped(Effect.flip(still), { startImmediately: true })
    yield* quiet
    yield* pictureAt(0)
    yield* quiet
    yield* TestCdp.lose
    assert.strictEqual((yield* Fiber.join(waiting))._tag, "BrowserLost")
  }).pipe(
    Effect.scoped,
    Effect.provide(TestCdp.layer([TestCdp.reply(Page.captureScreenshot, () => Effect.never)]))
  ))

const named = TestCdp.reply(Page.addScriptToEvaluateOnNewDocument, () => Effect.succeed({ identifier: "1" }))

it.effect("a tab has left once it is elsewhere or only a frame went, and not where the page refuses", () => {
  const setsOut = Effect.andThen(
    TestCdp.emit(Page.frameStartedNavigating, {
      frameId: "tab",
      url: "https://a.example/",
      loaderId: "1",
      navigationType: "historySameDocument"
    }),
    TestCdp.emit(Page.frameStartedLoading, { frameId: "tab" })
  )
  const stops = TestCdp.emit(Page.frameStoppedLoading, { frameId: "tab" })
  const url = "https://a.example/#b"
  const isThere = TestCdp.emit(Page.navigatedWithinDocument, { frameId: "tab", url, navigationType: "other" })
  const answers = [
    Effect.void,
    Effect.andThen(setsOut, Effect.andThen(isThere, stops)),
    Effect.andThen(setsOut, stops)
  ]
  return Effect.gen(function*() {
    const tab = yield* Document.follow("tab", "https://a.example/", { ref: 0 })
    const session = yield* here
    const left = tab.left(session.send(Page.reload()))
    const went = [yield* left, yield* left]
    const refused = yield* Effect.forkScoped(left, { startImmediately: true })
    yield* quiet
    yield* TestClock.adjust("1 second")
    assert.deepStrictEqual([...went, yield* Fiber.join(refused)], [true, true, false])
  }).pipe(
    Effect.scoped,
    Effect.provide(TestCdp.layer([named, TestCdp.reply(Page.reload, () => answers.shift() ?? Effect.void)]))
  )
})

it.effect("a page that hangs on its way elsewhere is stopped once that is given up, or after half a minute", () =>
  Effect.gen(function*() {
    const tab = yield* Document.follow("tab", "https://a.example/", { ref: 0 })
    const stops = Effect.andThen(
      quiet,
      Effect.map(asked, (all) => Array.filter(all, (method) => method === "Page.stopLoading").length)
    )
    const givenUp = Effect.gen(function*() {
      const act = yield* Effect.forkScoped(tab.shown, { startImmediately: true })
      yield* quiet
      yield* Fiber.interrupt(act)
      return yield* stops
    })
    const leaves = TestCdp.emit(Page.frameRequestedNavigation, {
      frameId: "tab",
      reason: "anchorClick",
      url: "https://a.example/",
      disposition: "currentTab"
    })
    const where = yield* givenUp
    yield* leaves
    const onItsWay = yield* givenUp
    yield* TestCdp.emit(Page.frameStoppedLoading, { frameId: "tab" })
    yield* TestClock.adjust("20 seconds")
    yield* leaves
    yield* quiet
    yield* TestClock.adjust("29 seconds")
    const waiting = yield* stops
    yield* TestClock.adjust("1 second")
    assert.deepStrictEqual([where, onItsWay, waiting, yield* stops], [0, 1, 1, 2])
  }).pipe(Effect.scoped, Effect.provide(TestCdp.layer([named]))))

it.effect("a page that hangs is where Chrome last said, and its script is ended before it is left", () => {
  const url = "https://a.example/#b"
  let hangs = true
  const result = { type: "string", value: url } as const
  const says = Effect.suspend(() => hangs ? Effect.never : Effect.succeed({ result }))
  return Effect.gen(function*() {
    const tab = yield* Document.follow("tab", "https://a.example/", { ref: 0 })
    yield* TestCdp.emit(Page.navigatedWithinDocument, { frameId: "tab", url, navigationType: "other" })
    const ended = Effect.map(asked, Array.filter((method) => method === "Runtime.terminateExecution"))
    const passes = (time: number) => Effect.andThen(TestClock.adjust(time), quiet)
    const leaves = Effect.forkScoped(Effect.tap(tab.address, () => tab.freed), { startImmediately: true })
    const left = yield* leaves
    yield* quiet
    yield* passes(1000)
    yield* passes(1900)
    const before = yield* ended
    yield* passes(100)
    const after = yield* ended
    hangs = false
    yield* passes(1000)
    assert.deepStrictEqual([yield* Fiber.join(left), before.length, after.length], [url, 0, 1])
    // One that waits for the answer to a dialog doesn't hang, however long that takes.
    hangs = true
    yield* Effect.forkScoped(tab.asking(Effect.sleep("1 minute")), { startImmediately: true })
    const waits = yield* leaves
    yield* quiet
    yield* passes(59_000)
    hangs = false
    yield* passes(1000)
    assert.deepStrictEqual([yield* Fiber.join(waits), (yield* ended).length], [url, 1])
  }).pipe(
    Effect.scoped,
    Effect.provide(TestCdp.layer([named, TestCdp.reply(Runtime.evaluate, () => says)]))
  )
})

it.effect("an input that a page closes its tab on has come, and what comes later fails", () =>
  Effect.gen(function*() {
    const tab = yield* Cdp.attach("tab")
    const session = yield* Effect.provideService(here, Cdp.Session, tab)
    const press = session.input(Input.dispatchKeyEvent({ type: "keyDown" }))
    const pressing = yield* Effect.forkChild(press, { startImmediately: true })
    yield* TestCdp.emit(Target.detachedFromTarget, { sessionId: tab.id ?? "", targetId: "tab" })
    yield* Fiber.join(pressing)
    assert.deepStrictEqual(yield* Effect.flip(press), new PageGone({ because: "closed" }))
  }).pipe(
    Effect.scoped,
    Effect.provide(TestCdp.layer([TestCdp.reply(Input.dispatchKeyEvent, () => Effect.never)]))
  ))

it.effect("Chrome can hold requests back from the start on, and still can after the last rule", () =>
  Effect.gen(function*() {
    const add = yield* Requests.make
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
    const add = yield* Requests.make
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
    const add = yield* Requests.make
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
    const add = yield* Requests.make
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
    const add = yield* Requests.make
    yield* add("*", () => Effect.succeed(block))
    yield* TestCdp.emit(Fetch.requestPaused, paused("1", "chrome-extension://abc/background.js", "Script"))
    yield* TestCdp.emit(Fetch.requestPaused, paused("2", "chrome-extension://abc/page.html"))
    yield* quiet
    assert.deepStrictEqual(yield* answered, ["1 Fetch.continueRequest", "2 Fetch.failRequest"])
  }).pipe(Effect.scoped, Effect.provide(TestCdp.layer([having()]))))

it.effect("a request whose answer Chrome doesn't take is blocked, and the log says so", () => {
  const log: Array<string> = []
  const no = Effect.fail(new Cdp.CommandRefused({ method: "Fetch.fulfillRequest", code: -32602, why: "Invalid" }))
  const logger = Logger.make(({ message }) => log.push(String(Array.ensure(message)[0])))
  const chrome = TestCdp.layer([having(), TestCdp.reply(Fetch.fulfillRequest, () => no)])
  return Effect.gen(function*() {
    const add = yield* Requests.make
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
      const add = yield* Requests.make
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
    const add = yield* Requests.make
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
    const add = yield* Requests.make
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

it.effect("nobody waits for ever for a tab that ends while it is set up", () =>
  Effect.gen(function*() {
    const browser = yield* make
    yield* browser.onPage(() => Effect.never)
    const opening = yield* Effect.forkScoped(browser.newPage, { startImmediately: true })
    yield* quiet
    yield* TestCdp.emit(Target.detachedFromTarget, { sessionId: "with tab 1" })
    const tab = yield* Fiber.join(opening)
    assert.strictEqual((yield* Effect.flip(tab.send("Page.enable"))).reason._tag, "PageGone")
  }).pipe(Effect.scoped, Effect.provide(TestCdp.layer([]))))

it.effect("a program that follows what Chrome waits for by its name answers it by name too", () =>
  Effect.gen(function*() {
    const browser = yield* make
    const tab = yield* browser.newPage
    const pauses = yield* Queue.unbounded<string>()
    const pause = TestCdp.emit(Debugger.paused, { callFrames: [], reason: "other" }, "with tab 1")
    const resumed = Effect.andThen(quiet, Effect.map(asked, Array.filter((method) => method === "Debugger.resume")))
    yield* tab.on("Debugger.paused").pipe(
      Stream.runForEach(({ reason }) => Queue.offer(pauses, reason)),
      Effect.forkScoped({ startImmediately: true })
    )
    yield* pause
    assert.strictEqual(yield* Queue.take(pauses), "other")
    assert.deepStrictEqual(yield* resumed, [])
    yield* tab.send("Debugger.resume", {})
    assert.deepStrictEqual(yield* resumed, ["Debugger.resume"])
  }).pipe(Effect.scoped, Effect.provide(TestCdp.layer([]))))
