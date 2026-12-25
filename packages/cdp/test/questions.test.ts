/** Promise 4: what Chrome waits for gets exactly one answer. */
import { Cdp, Debugger, Fetch, Page, type Protocol, TestCdp } from "@effect-browser/cdp"
import { assert, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Queue from "effect/Queue"
import * as Scope from "effect/Scope"
import { quiet } from "./targets.ts"

const paused = (requestId: string): Protocol.Fetch.RequestPausedEvent => ({
  requestId,
  request: { url: "https://a.example", method: "GET", headers: {}, initialPriority: "High", referrerPolicy: "origin" },
  frameId: "1",
  resourceType: "Document"
})
const dialog = (type: Protocol.Page.DialogType): Protocol.Page.JavascriptDialogOpeningEvent => ({
  type,
  message: "",
  url: "",
  frameId: "1",
  hasBrowserHandler: false
})
const ask = (requestId: string) => TestCdp.emit(Fetch.requestPaused, paused(requestId))
/** The answers that went out, by what each says. */
const answers = Effect.andThen(
  quiet,
  Effect.map(
    TestCdp.sent,
    Array.map(({ method, params }) => [method, params])
  )
)
const goesOn = (requestId: string) => ["Fetch.continueRequest", { requestId }]
const fails = (requestId: string) => ["Fetch.failRequest", { requestId, errorReason: "Failed" }]
const fail = (requestId: string) => Fetch.failRequest({ requestId, errorReason: "Failed" })
const chrome = Effect.provide(TestCdp.layer([]))

it.effect("a question that nobody answers gets the usual answer at once", () =>
  Effect.gen(function*() {
    yield* ask("1")
    yield* TestCdp.emit(Fetch.authRequired, {
      ...paused("1"),
      authChallenge: { origin: "", scheme: "basic", realm: "" }
    })
    for (const type of ["alert", "confirm", "prompt", "beforeunload"] as const) {
      yield* TestCdp.emit(Page.javascriptDialogOpening, dialog(type))
    }
    yield* TestCdp.emit(Page.screencastFrame, {
      data: "",
      sessionId: 7,
      metadata: {
        offsetTop: 0,
        pageScaleFactor: 1,
        deviceWidth: 1,
        deviceHeight: 1,
        scrollOffsetX: 0,
        scrollOffsetY: 0
      }
    })
    yield* TestCdp.emit(Debugger.paused, { callFrames: [], reason: "other" })
    assert.deepStrictEqual(yield* answers, [
      goesOn("1"),
      ["Fetch.continueWithAuth", { requestId: "1", authChallengeResponse: { response: "CancelAuth" } }],
      ["Page.handleJavaScriptDialog", { accept: true }],
      ["Page.handleJavaScriptDialog", { accept: false }],
      ["Page.handleJavaScriptDialog", { accept: false }],
      ["Page.handleJavaScriptDialog", { accept: true }],
      ["Page.screencastFrameAck", { sessionId: 7 }],
      ["Debugger.resume", {}]
    ])
  }).pipe(chrome))
it.effect("a handler answers, and where it doesn't, or fails, or dies, the usual answer is given", () =>
  Effect.gen(function*() {
    yield* Cdp.answer(Fetch.requestPaused, ({ requestId }) => {
      if (requestId === "answers") return fail(requestId)
      if (requestId === "fails") return Effect.fail("no")
      return requestId === "dies" ? Effect.die("no") : Effect.void
    })
    for (const requestId of ["answers", "fails", "dies", "nothing"]) yield* ask(requestId)
    assert.deepStrictEqual(yield* answers, [
      fails("answers"),
      goesOn("fails"),
      goesOn("dies"),
      goesOn("nothing")
    ])
  }).pipe(Effect.scoped, chrome))
it.effect("the questions under way get their answer when the scope closes, and a slow one holds up no other", () =>
  Effect.gen(function*() {
    const scope = yield* Scope.make()
    yield* Cdp.answer(Fetch.requestPaused, ({ requestId }) => requestId === "slow" ? Effect.never : fail(requestId))
      .pipe(Effect.provideService(Scope.Scope, scope))
    yield* ask("slow")
    yield* ask("quick")
    assert.deepStrictEqual(yield* answers, [fails("quick")])
    yield* Scope.close(scope, Exit.void)
    assert.deepStrictEqual(yield* answers, [fails("quick"), goesOn("slow")])
  }).pipe(chrome))
it.effect("of two parts that could answer, one that doesn't leaves it to the other", () =>
  Effect.gen(function*() {
    const looked = yield* Deferred.make<void>()
    yield* Cdp.answer(Fetch.requestPaused, () => Effect.void)
    yield* Cdp.answer(Fetch.requestPaused, ({ requestId }) => Effect.andThen(Deferred.await(looked), fail(requestId)))
    yield* ask("1")
    assert.deepStrictEqual(yield* answers, [])
    yield* Deferred.succeed(looked, undefined)
    assert.deepStrictEqual(yield* answers, [fails("1")])
  }).pipe(Effect.scoped, chrome))
it.effect("an answer that Chrome refuses is none", () =>
  Effect.gen(function*() {
    yield* Cdp.answer(Fetch.requestPaused, ({ requestId }) => fail(requestId))
    yield* ask("1")
    assert.deepStrictEqual(yield* answers, [fails("1"), goesOn("1")])
  }).pipe(
    Effect.scoped,
    Effect.provide(TestCdp.layer([
      TestCdp.reply(Fetch.failRequest, () =>
        Effect.fail(new Cdp.CommandRefused({ method: "", code: -32000, why: "No." })))
    ]))
  ))
it.effect("a pause that a program holds waits for its answer, and gets the usual one when the program is done", () =>
  Effect.gen(function*() {
    yield* Effect.gen(function*() {
      const pauses = yield* Cdp.hold(Debugger.paused)
      yield* TestCdp.emit(Debugger.paused, { callFrames: [], reason: "other" })
      assert.strictEqual((yield* Queue.take(pauses)).reason, "other")
      assert.deepStrictEqual(yield* answers, [])
      yield* Debugger.stepOver()
      yield* TestCdp.emit(Debugger.paused, { callFrames: [], reason: "step" })
      assert.strictEqual((yield* Queue.take(pauses)).reason, "step")
    }).pipe(Effect.scoped)
    assert.deepStrictEqual(yield* answers, [["Debugger.stepOver", {}], ["Debugger.resume", {}]])
  }).pipe(chrome))
it.effect("whoever only looks on answers nothing", () =>
  Effect.gen(function*() {
    const seen = yield* Cdp.subscribe(Cdp.anyOf(Fetch.requestPaused))
    yield* ask("1")
    assert.deepStrictEqual(yield* answers, [goesOn("1")])
    assert.strictEqual((yield* Queue.take(seen)).params.requestId, "1")
  }).pipe(Effect.scoped, chrome))
