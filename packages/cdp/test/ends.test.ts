/** Promise 1: nothing hangs. */
import { Cdp, Inspector, Page, Runtime, Target, TestCdp } from "@effect-browser/cdp"
import { assert, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import { constVoid } from "effect/Function"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Queue from "effect/Queue"
import * as Record from "effect/Record"
import * as Socket from "effect/socket/Socket"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as TestClock from "effect/testing/TestClock"
import { makeSessions } from "../src/internal/sessions.ts"
import { speaking } from "../src/internal/speaking.ts"
import { appear, heard, lines, quiet } from "./targets.ts"

const never = TestCdp.reply(Runtime.evaluate, () => Effect.never)
const evaluate = Runtime.evaluate({ expression: "1" })
const chrome = Effect.provide(TestCdp.layer([never]))
/** Everything that a program can wait for, on the session at hand. */
const waiting = Effect.fnUntraced(function*() {
  const loads = yield* Cdp.subscribe(Page.loadEventFired)
  const dialogs = yield* Cdp.hold(Page.javascriptDialogOpening)
  return yield* Effect.all([
    Effect.flip(evaluate),
    Effect.flip(Queue.take(loads)),
    Effect.flip(Queue.take(dialogs)),
    Effect.flip(Cdp.ended),
    Effect.flip(Stream.runDrain(Cdp.during(Page.frameNavigated, Effect.never)))
  ], { concurrency: 5 })
}, Effect.map(Array.map((failure) => "because" in failure ? failure.because : failure._tag)))

const ends = {
  closed: TestCdp.emit(Target.detachedFromTarget, { sessionId: "on tab", targetId: "tab" }),
  crashed: TestCdp.emit(Inspector.targetCrashed, undefined, "on tab"),
  detached: TestCdp.emit(Inspector.detached, { reason: "replaced_with_devtools" }, "on tab"),
  lost: TestCdp.lose
}
for (const [because, end] of Record.toEntries(ends)) {
  it.effect(`says that the session is ${because}, to whoever waits and to whoever comes later`, () =>
    Effect.gen(function*() {
      const tab = yield* Cdp.attach("tab")
      // A session in the session ends with it.
      const frame = yield* Effect.provideService(Cdp.attach("frame"), Cdp.Session, tab)
      const onTab = Effect.provideService(waiting(), Cdp.Session, tab)
      const onFrame = Effect.provideService(waiting(), Cdp.Session, frame)
      const before = yield* Effect.forkChild(Effect.all([onTab, onFrame], { concurrency: 2 }))
      yield* quiet
      const waits = Array.filter(yield* lines, String.startsWith("Runtime.evaluate"))
      assert.deepStrictEqual(waits, ["Runtime.evaluate @ on tab", "Runtime.evaluate @ on frame"])
      yield* end
      const all = Array.replicate(because, 5)
      assert.deepStrictEqual(yield* Fiber.join(before), [all, all])
      assert.deepStrictEqual(yield* Effect.all([onTab, onFrame], { concurrency: 1 }), [all, all])
    }).pipe(Effect.scoped, chrome))
}
it.effect("says of a command without an answer whether it was sent", () =>
  Effect.gen(function*() {
    const tab = yield* Cdp.attach("tab")
    const onTab = Effect.provideService(Effect.flip(evaluate), Cdp.Session, tab)
    const before = yield* Effect.forkChild(onTab, { startImmediately: true })
    yield* heard
    yield* ends.closed
    const all = Array.map([yield* Fiber.join(before), yield* onTab], (failure) =>
      failure._tag === "SessionEnded" ? [failure.because, failure.unanswered] : failure._tag)
    assert.deepStrictEqual(all, [["closed", "Runtime.evaluate"], ["closed", undefined]])
  }).pipe(Effect.scoped, chrome))
it.effect("tells whoever follows the end of a session before a command on it fails", () =>
  Effect.gen(function*() {
    const tab = yield* Cdp.attach("tab")
    const said: Array<string> = []
    const command = Effect.flip(Effect.provideService(evaluate, Cdp.Session, tab))
    const waiting = [
      Effect.andThen(command, Effect.sync(() => said.push("command"))),
      Effect.andThen(Effect.flip(tab.ended), Effect.sync(() => said.push("end")))
    ]
    const both = yield* Effect.forEach(waiting, Effect.forkChild({ startImmediately: true }), { concurrency: 1 })
    yield* heard
    yield* ends.closed
    yield* Fiber.joinAll(both)
    assert.deepStrictEqual(said, ["end", "command"])
  }).pipe(Effect.scoped, chrome))
it.effect("ends only the session that ended", () =>
  Effect.gen(function*() {
    const tab = yield* Cdp.attach("tab")
    const other = yield* Cdp.attach("other")
    yield* TestCdp.emit(Inspector.targetCrashed, undefined, "on tab")
    yield* Effect.provideService(heard, Cdp.Session, other)
    yield* heard
    assert.strictEqual((yield* Effect.flip(tab.ended)).message, "The target crashed.")
  }).pipe(Effect.scoped, chrome))
it.effect("takes Chrome's word that a session is unknown for its end", () =>
  Effect.gen(function*() {
    const tab = yield* Cdp.attach("tab")
    const why = yield* Effect.flip(Effect.provideService(Page.getFrameTree(), Cdp.Session, tab))
    assert.strictEqual(why.message, "The session was detached: Session with given id not found.")
    assert.strictEqual(yield* Effect.flip(tab.ended), why)
  }).pipe(
    Effect.scoped,
    Effect.provide(TestCdp.layer([
      TestCdp.reply(Page.getFrameTree, () =>
        Effect.fail(
          new Cdp.CommandRefused({ method: "", code: -32001, why: "Session with given id not found." })
        ))
    ]))
  ))
it.effect("says what Chrome refused, and why", () =>
  Effect.gen(function*() {
    const refused = yield* Effect.flip(evaluate)
    assert.deepStrictEqual([refused._tag, refused.message], [
      "CommandRefused",
      "Chrome refused Runtime.evaluate: No."
    ])
  }).pipe(Effect.provide(TestCdp.layer([
    TestCdp.reply(Runtime.evaluate, () => Effect.fail(new Cdp.CommandRefused({ method: "", code: 1, why: "No." })))
  ]))))
it.effect("leaves nothing of a command that is interrupted, and takes no harm from its answer", () =>
  Effect.gen(function*() {
    const answered = yield* Deferred.make<{ readonly frameId: string }>()
    const slow = TestCdp.reply(Page.navigate, () => Deferred.await(answered))
    yield* Effect.gen(function*() {
      assert.isTrue(Option.isNone(yield* Effect.timeoutOption(Page.navigate({ url: "" }), "1 second")))
      yield* Deferred.succeed(answered, { frameId: "1" })
      yield* heard
      assert.deepStrictEqual(yield* lines, ["Page.navigate", "Page.bringToFront"])
    }).pipe(Effect.provide(TestCdp.layer([slow])))
  }).pipe(TestClock.withLive))
it.effect("doesn't remember a command that is interrupted", () =>
  Effect.gen(function*() {
    const sessions = makeSessions(constVoid)
    const session = speaking(sessions, sessions.root, yield* Effect.scope)
    const sending = yield* Effect.forkChild(session.send(Page.navigate, { url: "" }), { startImmediately: true })
    assert.strictEqual(sessions.calls.size, 1)
    yield* Fiber.interrupt(sending)
    assert.strictEqual(sessions.calls.size, 0)
  }).pipe(Effect.scoped))
it.effect("sends again what came between two pages, when Chrome has done nothing", () =>
  Effect.gen(function*() {
    let times = 0
    const why = "Not attached to an active page"
    const navigating = TestCdp.reply(Page.navigate, () =>
      ++times < 3
        ? Effect.fail(new Cdp.CommandRefused({ method: "", code: -32000, why }))
        : Effect.succeed({ frameId: "1" }))
    const going = yield* Page.navigate({ url: "" }).pipe(
      Effect.provide(TestCdp.layer([navigating])),
      Effect.forkChild({ startImmediately: true })
    )
    yield* TestClock.adjust("1 second")
    assert.deepStrictEqual([yield* Fiber.join(going), times], [{ frameId: "1" }, 3])
  }))
it.effect("a word that isn't JSON ends the connection, as nothing after it can be trusted", () =>
  Effect.gen(function*() {
    const inbox = yield* Queue.unbounded<string>()
    const socket = Socket.make({
      reader: Effect.succeed({ pull: Queue.takeAll(inbox), upgrade: () => Effect.void }),
      writer: Effect.succeed({ write: () => Effect.void, writeAll: () => Queue.offer(inbox, "{") })
    })
    const why = yield* Effect.flip(evaluate).pipe(
      Effect.provide(Layer.provide(Cdp.layer, Layer.succeed(Socket.Socket, socket)))
    )
    assert.match(why.message, /^There is no connection to Chrome: .*JSON/)
  }))
it.effect("fails what is sent to a tab that has gone before it ran its first line", () =>
  Effect.gen(function*() {
    const tabs = yield* Queue.unbounded<Cdp.SessionService>()
    yield* Cdp.forEachTarget(() =>
      Effect.andThen(Effect.flatMap(Cdp.Session, (tab) => Queue.offer(tabs, tab)), Effect.never)
    )
    yield* appear("tab", { isHeld: true })
    const tab = yield* Queue.take(tabs)
    yield* ends.closed
    yield* heard
    const why = yield* Effect.flip(Effect.provideService(Page.enable(), Cdp.Session, tab))
    assert.strictEqual(why.message, "The target was closed.")
  }).pipe(Effect.scoped, chrome))
it.effect("a tab that comes when nobody waits for it any more is closed", () =>
  Effect.gen(function*() {
    const created = yield* Deferred.make<{ readonly targetId: string }>()
    const slow = TestCdp.reply(Target.createTarget, () => Deferred.await(created))
    yield* Effect.gen(function*() {
      const inTab = Effect.provide(evaluate, Cdp.layerTab)
      assert.isTrue(Option.isNone(yield* Effect.timeoutOption(inTab, "50 millis")))
      yield* Deferred.succeed(created, { targetId: "tab" })
      yield* quiet
      assert.deepStrictEqual(yield* lines, ["Target.createTarget", "Target.closeTarget"])
    }).pipe(Effect.provide(TestCdp.layer([slow])))
  }).pipe(TestClock.withLive))
it.effect("a connection that has gone silent holds nobody up for long", () =>
  Effect.gen(function*() {
    const silent = Socket.make({
      reader: Effect.succeed({ pull: Effect.never, upgrade: () => Effect.void }),
      writer: Effect.succeed({ write: () => Effect.never, writeAll: () => Effect.never })
    })
    const over = Effect.provide(Layer.provide(Cdp.layer, Layer.succeed(Socket.Socket, silent)))
    const inTab = Effect.provide(evaluate, Cdp.layerTab)
    const program = Effect.all([evaluate, Effect.scoped(Cdp.attach("tab")), inTab], { concurrency: 3 }).pipe(
      Effect.timeoutOption("1 second"),
      over
    )
    const running = yield* Effect.forkChild(program)
    yield* quiet
    yield* TestClock.adjust("1 second")
    yield* quiet
    yield* TestClock.adjust("3 seconds")
    assert.isTrue(Option.isNone(yield* Fiber.join(running)))
  }))
