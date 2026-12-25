/** What a browser and its tabs say to Chrome, over a made-up one. */
import { Input, Inspector, Page, Runtime, Target, TestCdp } from "@effect-browser/cdp"
import * as Cdp from "@effect-browser/cdp/Cdp"
import { assert, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Formatter from "effect/Formatter"
import * as Layer from "effect/Layer"
import * as Queue from "effect/Queue"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as TestClock from "effect/testing/TestClock"
import * as Chrome from "../src/internal/chrome/chrome.ts"
import * as Document from "../src/internal/chrome/document.ts"
import * as Pictures from "../src/internal/chrome/pictures.ts"
import { here } from "../src/internal/chrome/session.ts"
import { refOf } from "../src/internal/page/tree.ts"
import { trusted } from "../src/internal/page/trusted.ts"
import { holding, Page as Current } from "../src/Page.ts"
import { type PageError, PageGone } from "../src/PageError.ts"

const asked = Effect.map(TestCdp.sent, Array.map(({ method }) => method))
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

it.live("a picture of an element is none where another page comes meanwhile", () => {
  const views = [{ box: { x: 0, y: 0, width: 4, height: 3 }, ratio: 1 }, "gone"]
  const ask = () => Effect.sync(() => trusted<never>(views.shift()))
  return Effect.gen(function*() {
    const { screenshot } = yield* Pictures.make({ ask, begun: Effect.sleep("30 millis") }, Effect.void)
    assert.strictEqual((yield* Effect.flip(screenshot(refOf("e1"), 1)))._tag, "NotFound")
  }).pipe(
    Effect.scoped,
    Effect.provide(TestCdp.layer([TestCdp.reply(Page.captureScreenshot, () => Effect.never)])),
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
    assert.deepStrictEqual([...went, yield* Fiber.join(refused)], [undefined, undefined, "net::ERR_ABORTED"])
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

/** Our script is in the page from now on. */
const isIn = TestCdp.emit(Runtime.executionContextCreated, {
  context: { id: 1, origin: "", name: "effectBrowser-", uniqueId: "1", auxData: { frameId: "tab" } }
})

it.effect("an act is over once its page isn't let go, and nothing that this loads is stopped", () =>
  Effect.gen(function*() {
    const tab = yield* Document.follow("tab", "https://a.example/", { ref: 0 })
    yield* isIn
    yield* TestCdp.emit(Page.frameRequestedNavigation, {
      frameId: "tab",
      reason: "anchorClick",
      url: "https://b.example/",
      disposition: "currentTab"
    })
    const act = yield* Effect.forkScoped(tab.shown, { startImmediately: true })
    yield* quiet
    yield* tab.asking("beforeunload", Effect.succeed(false))
    assert.strictEqual(yield* Fiber.join(act), "came")
    yield* quiet
    yield* TestClock.adjust("30 seconds")
    yield* quiet
    assert.notInclude(yield* asked, "Page.stopLoading")
  }).pipe(
    Effect.scoped,
    Effect.provide(TestCdp.layer([
      named,
      TestCdp.reply(Runtime.evaluate, () => Effect.succeed({ result: { type: "string", value: "came" } as const }))
    ]))
  ))

it.effect("gives what JSON has no word for, and reads a page as text", () => {
  const seen = { url: "https://a.example/", title: "A", last: 7, reading: 1, glimpses: [] }
  const answers = [
    ...Array.map(["-0", "NaN", "-Infinity", "12n"], (unserializableValue) => ({ type: "number", unserializableValue })),
    { type: "string", value: Formatter.formatJson(seen) }
  ] as const
  let asks = 0
  return Effect.gen(function*() {
    const last = { ref: 0 }
    const tab = yield* Document.follow("tab", "https://a.example/", last)
    yield* isIn
    const values = yield* Effect.replicateEffect(tab.run("x"), 4, { concurrency: 1 })
    const { title } = yield* tab.read
    assert.deepStrictEqual([values, title, last.ref], [[-0, NaN, -Infinity, 12n], "A", 7])
  }).pipe(
    Effect.scoped,
    Effect.provide(TestCdp.layer([
      named,
      TestCdp.reply(Runtime.evaluate, () => Effect.sync(() => trusted<never>({ result: answers[asks++] })))
    ]))
  )
})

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
    yield* Effect.forkScoped(tab.asking("alert", Effect.as(Effect.sleep("1 minute"), true)), { startImmediately: true })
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
  TestCdp.reply(Runtime.evaluate, () => Effect.never),
  TestCdp.reply(Page.captureScreenshot, () => Effect.never),
  TestCdp.reply(Target.closeTarget, () => Effect.as(goes, { success: true }))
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
