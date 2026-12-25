/** What a tab tells of itself, and what Chrome waits on there, over a made-up one. */
import { Fetch, Network, Page, type Protocol, Runtime, Target, TestCdp } from "@effect-browser/cdp"
import { assert, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import type * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as Chrome from "../src/internal/chrome/chrome.ts"
import { trusted } from "../src/internal/page/trusted.ts"
import type { PageError } from "../src/PageError.ts"

const quiet = Effect.repeat(Effect.yieldNow, { times: 100 })
const appears = TestCdp.emit(Target.attachedToTarget, {
  sessionId: "on tab",
  waitingForDebugger: false,
  targetInfo: { targetId: "tab", type: "page", title: "", url: "", attached: true, canAccessOpener: false }
})
/** A Chrome that can open one tab. */
const chrome = TestCdp.layer([
  TestCdp.reply(Target.createTarget, () => Effect.as(appears, { targetId: "tab" })),
  TestCdp.reply(Page.addScriptToEvaluateOnNewDocument, () => Effect.succeed({ identifier: "1" })),
  TestCdp.reply(Runtime.evaluate, () => Effect.never),
  TestCdp.reply(
    Target.closeTarget,
    () =>
      Effect.as(TestCdp.emit(Target.detachedFromTarget, { sessionId: "on tab", targetId: "tab" }), { success: true })
  )
])

/** A dialog in the one tab. The browser can show it to a person, unless it has no windows. */
const asks = (dialog: Partial<Protocol.Page.JavascriptDialogOpeningEvent> = {}) =>
  TestCdp.emit(Page.javascriptDialogOpening, {
    url: "",
    frameId: "tab",
    message: "",
    type: "confirm",
    hasBrowserHandler: true,
    ...dialog
  }, "on tab")
const answers = Effect.andThen(
  quiet,
  Effect.map(
    TestCdp.sent,
    Array.flatMap(({ method, params }) => method === "Page.handleJavaScriptDialog" ? [params] : [])
  )
)

it.effect("a dialog in somebody else's tab is left to them, where they can see it", () => {
  type Browser = Effect.Success<typeof Chrome.make>
  const answered = (
    making: typeof Chrome.make,
    opens: (browser: Browser) => Effect.Effect<unknown, PageError, Scope.Scope | TestCdp.TestCdp>,
    hasBrowserHandler = true
  ) =>
    Effect.gen(function*() {
      yield* opens(yield* making)
      yield* quiet
      yield* asks({ hasBrowserHandler })
      return yield* answers
    }).pipe(Effect.scoped, Effect.provide(chrome))
  return Effect.gen(function*() {
    const no = [{ accept: false }]
    assert.deepStrictEqual([
      yield* answered(Chrome.join, () => appears),
      yield* answered(Chrome.join, () => appears, false),
      yield* answered(Chrome.join, ({ newPage }) => newPage),
      yield* answered(Chrome.make, () => appears)
    ], [[], no, no, no])
  })
})

it.effect("the late answer to a dialog that is gone doesn't go to the next one", () =>
  Effect.gen(function*() {
    const browser = yield* Chrome.make
    yield* browser.newPage
    const late = yield* Deferred.make<boolean>()
    yield* browser.onDialog(({ message }) => message === "first" ? Deferred.await(late) : Effect.never)
    yield* asks({ message: "first" })
    yield* quiet
    yield* TestCdp.emit(Page.javascriptDialogClosed, { frameId: "tab", result: false, userInput: "" }, "on tab")
    yield* asks({ message: "second" })
    yield* quiet
    yield* Deferred.succeed(late, true)
    assert.deepStrictEqual(yield* answers, [])
  }).pipe(Effect.scoped, Effect.provide(chrome)))

it.effect("OK to a prompt keeps the text that it came with", () =>
  Effect.gen(function*() {
    const browser = yield* Chrome.make
    yield* browser.newPage
    yield* browser.onDialog(() => Effect.succeed(true))
    yield* asks({ type: "prompt", defaultPrompt: "1" })
    assert.deepStrictEqual(yield* answers, [{ accept: true, promptText: "1" }])
  }).pipe(Effect.scoped, Effect.provide(chrome)))

it.effect("what else Chrome waits on is the program's to answer while it follows that", () =>
  Effect.gen(function*() {
    const browser = yield* Chrome.make
    const tab = yield* browser.newPage
    const seen: Array<string> = []
    const watches = tab.on("Fetch.requestPaused").pipe(
      Stream.runForEach(({ requestId }) => Effect.sync(() => seen.push(requestId))),
      Effect.forkScoped({ startImmediately: true })
    )
    yield* watches
    yield* tab.on("Fetch.requestPaused").pipe(
      Stream.runForEach(({ requestId }) => tab.send("Fetch.failRequest", { requestId, errorReason: "Failed" })),
      Effect.forkScoped({ startImmediately: true })
    )
    yield* watches
    yield* TestCdp.emit(Fetch.requestPaused, {
      requestId: "1",
      request: { url: "", method: "GET", headers: {}, initialPriority: "High", referrerPolicy: "origin" },
      frameId: "tab",
      resourceType: "Document"
    }, "on tab")
    yield* quiet
    const said = Array.filter(yield* TestCdp.sent, ({ method }) => /^Fetch\.(continue|fail)/.test(method))
    assert.deepStrictEqual(Array.map(said, ({ method }) => method), ["Fetch.failRequest"])
    assert.deepStrictEqual(seen, ["1", "1"])
  }).pipe(Effect.scoped, Effect.provide(chrome)))

it.effect("a redirect tells how each hop of it was answered", () => {
  const told: Array<string> = []
  const sends = (url: string, redirectResponse?: { readonly status: number }) =>
    TestCdp.emit(
      Network.requestWillBeSent,
      trusted({ requestId: "1", type: "Document", request: { method: "GET", url, headers: {} }, redirectResponse }),
      "on tab"
    )
  return Effect.gen(function*() {
    const browser = yield* Chrome.make
    const tab = yield* browser.newPage
    yield* tab.events.pipe(
      Stream.runForEach((event) =>
        Effect.sync(() => {
          if (event._tag === "Requested") told.push(event.url)
          if (event._tag === "Responded") told.push(`${event.status}`)
        })
      ),
      Effect.forkScoped({ startImmediately: true })
    )
    yield* sends("https://a.example/")
    yield* sends("https://b.example/", { status: 302 })
    yield* quiet
    assert.deepStrictEqual(told, ["https://a.example/", "302", "https://b.example/"])
  }).pipe(Effect.scoped, Effect.provide(chrome))
})
