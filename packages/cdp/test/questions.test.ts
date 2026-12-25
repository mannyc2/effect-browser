/** Promise 4: what Chrome waits for gets exactly one answer. */
import * as Everything from "@effect-browser/cdp"
import { Cdp, Debugger, Fetch, Inspector, Page, type Protocol, TestCdp } from "@effect-browser/cdp"
import { assert, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Queue from "effect/Queue"
import * as Record from "effect/Record"
import * as Scope from "effect/Scope"
import * as String from "effect/String"
import { questions } from "../src/internal/questions.ts"
import { lines, quiet } from "./targets.ts"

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
const frame: Protocol.Page.ScreencastFrameEvent = {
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
}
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
const refusing = Effect.provide(TestCdp.layer([
  TestCdp.reply(Fetch.failRequest, () => Effect.fail(new Cdp.CommandRefused({ method: "", code: -32000, why: "No." })))
]))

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
    yield* TestCdp.emit(Page.screencastFrame, frame)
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
it.effect("a handler answers, and where it doesn't, or fails, dies or throws, the usual answer is given", () =>
  Effect.gen(function*() {
    yield* Cdp.answer(Fetch.requestPaused, ({ requestId }) => {
      if (requestId === "answers") return fail(requestId)
      if (requestId === "fails") return Effect.fail("no")
      if (requestId === "throws") Option.getOrThrow(Option.none())
      return requestId === "dies" ? Effect.die("no") : Effect.void
    })
    for (const requestId of ["answers", "fails", "dies", "throws", "nothing"]) yield* ask(requestId)
    assert.deepStrictEqual(yield* answers, [
      fails("answers"),
      goesOn("fails"),
      goesOn("dies"),
      goesOn("throws"),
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
it.effect("the part that came last is asked first, and the one before it where that gives no answer", () =>
  Effect.gen(function*() {
    const looked = yield* Deferred.make<void>()
    yield* Cdp.answer(Fetch.requestPaused, ({ requestId }) => fail(requestId))
    yield* Cdp.answer(
      Fetch.requestPaused,
      ({ requestId }) => requestId === "1" ? Deferred.await(looked) : Fetch.continueRequest({ requestId })
    )
    yield* ask("1")
    yield* ask("2")
    assert.deepStrictEqual(yield* answers, [goesOn("2")])
    yield* Deferred.succeed(looked, undefined)
    assert.deepStrictEqual(yield* answers, [goesOn("2"), fails("1")])
  }).pipe(Effect.scoped, chrome))
it.effect("whoever gave an answer that Chrome refuses may give another", () =>
  Effect.gen(function*() {
    yield* Cdp.answer(Fetch.requestPaused, ({ requestId }) =>
      Effect.catchTag(fail(requestId), "CommandRefused", () =>
        Fetch.continueRequest({ requestId, url: "b" })))
    yield* ask("1")
    assert.deepStrictEqual(yield* answers, [fails("1"), ["Fetch.continueRequest", { requestId: "1", url: "b" }]])
  }).pipe(Effect.scoped, refusing))
it.effect("an answer that Chrome refuses is none", () =>
  Effect.gen(function*() {
    yield* Cdp.answer(Fetch.requestPaused, ({ requestId }) => fail(requestId))
    yield* ask("1")
    assert.deepStrictEqual(yield* answers, [fails("1"), goesOn("1")])
  }).pipe(Effect.scoped, refusing))
it.effect("an answer on its way is the only one, though the program is done", () =>
  Effect.gen(function*() {
    yield* Effect.scoped(Effect.gen(function*() {
      const requests = yield* Cdp.hold(Fetch.requestPaused)
      yield* ask("1")
      const { requestId } = yield* Queue.take(requests)
      yield* Cdp.tell(fail(requestId))
    }))
    assert.deepStrictEqual(yield* answers, [fails("1")])
  }).pipe(Effect.provide(TestCdp.layer([TestCdp.reply(Fetch.failRequest, () => Effect.never)]))))
it.effect("an answer that Chrome refuses once the program is done is followed by the usual one", () =>
  Effect.gen(function*() {
    const refused = yield* Deferred.make<never, Cdp.CommandRefused>()
    yield* Effect.gen(function*() {
      yield* Effect.scoped(Effect.gen(function*() {
        yield* Cdp.answer(Fetch.requestPaused, ({ requestId }) => fail(requestId))
        yield* ask("1")
        yield* quiet
      }))
      assert.deepStrictEqual(yield* answers, [fails("1")])
      yield* Deferred.fail(refused, new Cdp.CommandRefused({ method: "", code: -32000, why: "No." }))
      assert.deepStrictEqual(yield* answers, [fails("1"), goesOn("1")])
    }).pipe(Effect.provide(TestCdp.layer([TestCdp.reply(Fetch.failRequest, () => Deferred.await(refused))])))
  }))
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
it.effect("the frames of a screencast have one id, and each is acknowledged", () =>
  Effect.gen(function*() {
    const seen = yield* Deferred.make<void>()
    yield* Cdp.answer(Page.screencastFrame, () => Deferred.await(seen))
    for (let n = 0; n < 3; n++) yield* TestCdp.emit(Page.screencastFrame, frame)
    const ack = ["Page.screencastFrameAck", { sessionId: 7 }]
    assert.deepStrictEqual(yield* answers, [])
    yield* Deferred.succeed(seen, undefined)
    assert.deepStrictEqual(yield* answers, [ack, ack, ack])
  }).pipe(Effect.scoped, chrome))
it.effect("a tab that crashed goes on when it is loaded again, though nobody can answer there any more", () =>
  Effect.gen(function*() {
    const tab = yield* Cdp.attach("tab")
    yield* Effect.provideService(Cdp.answer(Fetch.requestPaused, () => Effect.never), Cdp.Session, tab)
    yield* TestCdp.emit(Inspector.targetCrashed, undefined, tab.id)
    yield* TestCdp.emit(Fetch.requestPaused, paused("1"), tab.id)
    assert.deepStrictEqual((yield* answers).slice(1), [goesOn("1")])
  }).pipe(Effect.scoped, chrome))
it.effect("whoever holds a dialog answers it, though Chrome also tells another session with the same tab", () =>
  Effect.gen(function*() {
    const [one, other] = [yield* Cdp.attach("tab"), yield* Cdp.attach("tab")]
    const decided = yield* Deferred.make<boolean>()
    yield* Cdp.answer(
      Page.javascriptDialogOpening,
      ({ message }) =>
        message === ""
          ? Effect.flatMap(Deferred.await(decided), (accept) => Page.handleJavaScriptDialog({ accept }))
          : Effect.void
    ).pipe(Effect.provideService(Cdp.Session, one))
    const opens = Effect.fnUntraced(function*(sessions: ReadonlyArray<Cdp.SessionService>, message = "") {
      for (const { id } of sessions) {
        yield* TestCdp.emit(Page.javascriptDialogOpening, { ...dialog("confirm"), message }, id)
      }
      yield* quiet
      return Array.drop(yield* lines, 2)
    })
    const yes = "Page.handleJavaScriptDialog @ on tab"
    assert.deepStrictEqual(yield* opens([other, one]), [])
    yield* Deferred.succeed(decided, true)
    yield* quiet
    assert.deepStrictEqual((yield* TestCdp.sent).at(-1)?.params, { accept: true })
    // Whichever of them hears of it, and in whatever order.
    assert.deepStrictEqual(yield* opens([one, other]), [yes, yes])
    assert.deepStrictEqual(yield* opens([other]), [yes, yes, yes])
    // Where the handler gives no answer, the usual one goes out once.
    assert.deepStrictEqual(yield* opens([other, one], "pass"), [yes, yes, yes, `${yes} (2)`])
  }).pipe(Effect.scoped, chrome))
it.effect("a dialog that somebody else answered gets no answer any more", () =>
  Effect.gen(function*() {
    const passes = yield* Deferred.make<void>()
    yield* Cdp.answer(Page.javascriptDialogOpening, () => Deferred.await(passes))
    yield* TestCdp.emit(Page.javascriptDialogOpening, dialog("confirm"))
    yield* TestCdp.emit(Page.javascriptDialogClosed, { frameId: "1", result: true, userInput: "" })
    yield* quiet
    yield* Deferred.succeed(passes, undefined)
    assert.deepStrictEqual(yield* answers, [])
  }).pipe(Effect.scoped, chrome))

const modules: Readonly<Record<string, object>> = Everything
const isInProtocol = (method: string) => {
  const [domain, name = ""] = String.split(method, ".")
  return Predicate.hasProperty({ ...modules[domain] }, name)
}
for (const { answers: commands, id, method } of Record.values(questions)) {
  for (const command of commands) {
    it.effect(`${command} is an answer to ${method}, the only one`, () =>
      Effect.gen(function*() {
        assert.deepStrictEqual([isInProtocol(command), isInProtocol(method)], [true, true])
        const question: Cdp.Question<string, unknown> = { method, isQuestion: true }
        const params = id === undefined ? {} : { [id]: "1" }
        yield* Effect.scoped(Effect.gen(function*() {
          yield* Cdp.hold(question)
          yield* TestCdp.emit(question, params)
          yield* quiet
          yield* Cdp.command<[object], unknown>(command)(params)
        }))
        assert.deepStrictEqual(yield* answers, [[command, params]])
      }).pipe(
        Effect.provide(TestCdp.layer([TestCdp.reply(Cdp.command<[object], unknown>(command), () => Effect.void)]))
      ))
  }
}
