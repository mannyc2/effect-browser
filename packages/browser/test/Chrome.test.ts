/** What a tab and the rules say to Chrome, over a made-up one. */
import { Fetch, Input, Inspector, Page, type Protocol, Runtime, Target, TestCdp } from "@effect-browser/cdp"
import * as Cdp from "@effect-browser/cdp/Cdp"
import { assert, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import * as Queue from "effect/Queue"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as TestClock from "effect/testing/TestClock"
import * as Chrome from "../src/internal/chrome/chrome.ts"
import * as Pictures from "../src/internal/chrome/pictures.ts"
import * as Requests from "../src/internal/chrome/requests.ts"
import { here } from "../src/internal/chrome/session.ts"
import { block } from "../src/internal/page/requests.ts"
import { trusted } from "../src/internal/page/trusted.ts"
import { holding, Page as Current } from "../src/Page.ts"
import { type PageError, PageGone } from "../src/PageError.ts"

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

/** What the pictures ask of a document. Another takes its place after `goes`. */
const document = (goes: Effect.Effect<void> = Effect.never) => ({
  ask: () => Effect.succeed(trusted<never>({ box: { x: 0, y: 0, width: 4, height: 3 }, ratio: 1 })),
  begun: () => goes
})

it.live("live pictures can be given up, though Chrome answers nothing while a page is on its way", () =>
  Effect.gen(function*() {
    const { screencast } = yield* Pictures.make(document(), Effect.void)
    yield* screencast.pipe(Stream.runDrain, Effect.timeoutOption("30 millis"))
    assert.deepStrictEqual(yield* asked, ["Page.startScreencast", "Page.stopScreencast"])
  }).pipe(
    Effect.scoped,
    Effect.provide(TestCdp.layer([TestCdp.reply(Page.startScreencast, () => Effect.never)]))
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
      const metadata = {
        timestamp: at / 1000,
        deviceWidth: 4,
        deviceHeight: 3,
        offsetTop: 0,
        pageScaleFactor: 1,
        scrollOffsetX: 0,
        scrollOffsetY: 0
      }
      yield* TestCdp.emit(Page.screencastFrame, { data: "/9g=", metadata, sessionId: 1 })
      return (yield* Queue.take(seen)) - 1e12
    })
    assert.deepStrictEqual([yield* shows(0, 90), yield* shows(100, 20), yield* shows(200, 300)], [90, 120, 220])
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

// Tabs, and how they end

const appears = TestCdp.emit(Target.attachedToTarget, {
  sessionId: "on tab",
  waitingForDebugger: false,
  targetInfo: { targetId: "tab", type: "page", title: "", url: "", attached: true, canAccessOpener: false }
})
const goes = TestCdp.emit(Target.detachedFromTarget, { sessionId: "on tab", targetId: "tab" })
/** A Chrome that tells of the one tab it can open, as it does once it is asked to tell of each. */
const chrome = [
  TestCdp.reply(Target.createTarget, () => Effect.as(appears, { targetId: "tab" })),
  TestCdp.reply(Page.addScriptToEvaluateOnNewDocument, () => Effect.succeed({ identifier: "1" })),
  TestCdp.reply(Runtime.evaluate, () => Effect.never)
]

it.effect("what a tab tells ends with the browser, as do the tabs that are opened, also for who asks later", () =>
  Effect.gen(function*() {
    const browser = yield* Chrome.make
    const tab = yield* browser.newPage
    const told = Effect.all([Stream.runCollect(tab.events), Stream.runCollect(browser.opened)], { concurrency: 2 })
    const before = yield* Effect.forkChild(told, { startImmediately: true })
    yield* TestCdp.lose
    assert.deepStrictEqual([yield* Fiber.join(before), yield* told], [[[], []], [[], []]])
  }).pipe(Effect.scoped, Effect.provide(TestCdp.layer(chrome))))

it.effect("once its scope has closed, a browser is lost to whoever waits for it, or uses it later", () => {
  let tabs = 0
  const one = TestCdp.reply(
    Target.createTarget,
    () => ++tabs === 1 ? Effect.as(appears, { targetId: "tab" }) : Effect.never
  )
  return Effect.gen(function*() {
    const scope = yield* Scope.make()
    const connection = yield* Layer.buildWithScope(TestCdp.layer([...chrome, one]), scope)
    const browser = yield* Chrome.make.pipe(Effect.provideContext(connection), Scope.provide(scope))
    const tab = yield* browser.newPage
    const uses: ReadonlyArray<Effect.Effect<void, PageError, Scope.Scope>> = [
      tab.settled,
      tab.still,
      Effect.asVoid(tab.evaluate("1")),
      Stream.runDrain(tab.outlines),
      Stream.runDrain(tab.screencast),
      Stream.runDrain(tab.changes),
      Effect.asVoid(browser.newPage)
    ]
    const reasons = Effect.forEach(uses, (use) => Effect.map(Effect.flip(use), ({ reason }) => reason._tag), {
      concurrency: uses.length
    })
    const waiting = yield* Effect.forkChild(reasons, { startImmediately: true })
    yield* quiet
    yield* Scope.close(scope, Exit.void)
    const lost = Array.map(uses, () => "BrowserLost")
    assert.deepStrictEqual([yield* Fiber.join(waiting), yield* reasons], [lost, lost])
  }).pipe(Effect.scoped)
})

it.effect("a tab that goes before it is set up keeps nobody waiting", () =>
  Effect.gen(function*() {
    const browser = yield* Chrome.make
    yield* browser.onPage(() => Effect.never)
    yield* appears
    yield* quiet
    const tab = yield* Effect.fromOption(Array.head(yield* browser.pages))
    const read = Effect.asVoid(tab.evaluate("1"))
    const reading = yield* Effect.forkChild(Effect.flip(read), { startImmediately: true })
    yield* goes
    assert.deepStrictEqual((yield* Fiber.join(reading)).reason, new PageGone({ because: "closed" }))
  }).pipe(Effect.scoped, Effect.provide(TestCdp.layer(chrome))))

it.effect("a tab that is closed already can be closed, and one that crashed is no longer open", () => {
  let isOpen = true
  const refused = new Cdp.CommandRefused({ method: "", code: -32000, why: "No target with given id found" })
  const closes = TestCdp.reply(Target.closeTarget, () => {
    if (!isOpen) return Effect.fail(refused)
    isOpen = false
    return Effect.as(goes, { success: true })
  })
  return Effect.gen(function*() {
    const browser = yield* Chrome.make
    const tab = yield* browser.newPage
    yield* tab.close
    yield* tab.close
    yield* browser.newPage
    const before = (yield* browser.pages).length
    yield* TestCdp.emit(Inspector.targetCrashed, undefined, "on tab")
    yield* quiet
    assert.deepStrictEqual([before, (yield* browser.pages).length], [1, 0])
  }).pipe(Effect.scoped, Effect.provide(TestCdp.layer([...chrome, closes])))
})

it.effect("a connection that has gone silent holds up each end for three seconds at most", () =>
  Effect.gen(function*() {
    const browser = yield* Chrome.make
    const holds = Effect.never.pipe(holding("Shift"), Effect.provideServiceEffect(Current, browser.newPage))
    const running = yield* Effect.forkChild(Effect.scoped(holds), { startImmediately: true })
    yield* quiet
    const ends = yield* Effect.forkChild(Fiber.interrupt(running), { startImmediately: true })
    yield* quiet
    // First the key, and then the tab.
    yield* TestClock.adjust("6 seconds")
    yield* Fiber.join(ends)
    const said = Array.filter(yield* asked, (method) => /KeyEvent|closeTarget/.test(method))
    assert.deepStrictEqual(said, ["Input.dispatchKeyEvent", "Input.dispatchKeyEvent", "Target.closeTarget"])
  }).pipe(
    Effect.scoped,
    Effect.provide(TestCdp.layer([
      ...chrome,
      TestCdp.reply(Input.dispatchKeyEvent, ({ type }) => type === "keyUp" ? Effect.never : Effect.void),
      TestCdp.reply(Target.closeTarget, () => Effect.never)
    ]))
  ))

it.effect("a tab that comes once nobody waits for it any more is closed", () =>
  Effect.gen(function*() {
    const browser = yield* Chrome.make
    const opening = yield* Effect.forkChild(Effect.scoped(browser.newPage), { startImmediately: true })
    yield* quiet
    const ends = yield* Effect.forkChild(Fiber.interrupt(opening), { startImmediately: true })
    yield* quiet
    yield* TestClock.adjust("3 seconds")
    yield* Fiber.join(ends)
    yield* TestClock.adjust("2 seconds")
    yield* quiet
    assert.include(yield* asked, "Target.closeTarget")
    assert.deepStrictEqual(yield* browser.pages, [])
  }).pipe(
    Effect.scoped,
    Effect.provide(TestCdp.layer([
      ...chrome,
      TestCdp.reply(Target.createTarget, () => Effect.delay(Effect.as(appears, { targetId: "tab" }), "5 seconds"))
    ]))
  ))
