/** Promise 3: no target slips by. */
import { Cdp, Inspector, Network, Page, Runtime, Target, TestCdp } from "@effect-browser/cdp"
import { assert, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Formatter from "effect/Formatter"
import { constVoid } from "effect/Function"
import * as Option from "effect/Option"
import * as Queue from "effect/Queue"
import * as Result from "effect/Result"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { makeSessions } from "../src/internal/sessions.ts"
import { appear, heard, lines, quiet } from "./targets.ts"

const letGo = "Runtime.runIfWaitingForDebugger"
const evaluating = TestCdp.reply(Runtime.evaluate, () => Effect.succeed({ result: { type: "undefined" } }))
const chrome = Effect.provide(TestCdp.layer([evaluating]))
const evaluate = Runtime.evaluate({ expression: "1" })
/** A handler that throws in place of giving an effect. */
const throws = () => Option.getOrThrow(Option.none<Effect.Effect<void>>())
/** How Chrome was told to tell of targets. */
const attachings = Effect.map(TestCdp.sent, Array.filter(({ method }) => method === "Target.setAutoAttach"))
/** What was sent on one target. */
const on = (name: string) =>
  Effect.andThen(
    quiet,
    Effect.map(lines, (all) =>
      Array.filterMap(all, (line) => {
        const [method, session] = String.split(line, " @ ")
        return session === `on ${name}` ? Result.succeed(method) : Result.failVoid
      }))
  )

it.effect("each target is set up before its first line, however deep, and then let go", () =>
  Effect.gen(function*() {
    const seen: Array.NonEmptyArray<string> = [""]
    yield* Cdp.forEachTarget(({ targetId }) => Effect.andThen(Effect.sync(() => seen.push(targetId)), Network.enable()))
    yield* appear("tab", { isHeld: true, canAccessOpener: true })
    yield* quiet
    yield* appear("frame", { type: "iframe", isHeld: true, on: "on tab" })
    yield* quiet
    yield* appear("worker", { type: "worker", isHeld: true, on: "on frame" })
    yield* quiet
    for (const name of ["tab", "frame", "worker"]) {
      assert.deepStrictEqual(yield* on(name), ["Target.setAutoAttach", "Network.enable", letGo])
    }
    assert.deepStrictEqual(seen, ["", "tab", "frame", "worker"])
    for (const { params } of yield* attachings) {
      assert.include(params, { autoAttach: true, waitForDebuggerOnStart: true })
    }
  }).pipe(Effect.scoped, chrome))
it.effect("what is only told leaves a silent target held until it is set up", () =>
  Effect.gen(function*() {
    yield* Cdp.forEachTarget(() =>
      Effect.gen(function*() {
        yield* Cdp.tell(Page.addScriptToEvaluateOnNewDocument({ source: "" }))
        yield* Network.enable()
      })
    )
    yield* appear("tab", { isHeld: true })
    assert.deepStrictEqual(yield* on("tab"), [
      "Target.setAutoAttach",
      "Page.addScriptToEvaluateOnNewDocument",
      "Network.enable",
      letGo
    ])
  }).pipe(Effect.scoped, chrome))
it.effect("the targets that are there are set up before the program goes on", () =>
  Effect.gen(function*() {
    const slow = yield* Deferred.make<void>()
    const seen: Array<string> = []
    const told = TestCdp.reply(Target.setAutoAttach, (_, session) =>
      session === undefined
        ? appear("tab")
        : session === "on tab"
        ? appear("frame", { type: "iframe", on: session })
        : Effect.void)
    yield* Effect.gen(function*() {
      const program = yield* Effect.forkScoped(Cdp.forEachTarget(({ targetId }) =>
        targetId === "tab"
          ? Effect.void
          : Effect.andThen(Deferred.await(slow), Effect.sync(() => seen.push(targetId)))
      ))
      yield* quiet
      assert.isUndefined(program.pollUnsafe())
      yield* Deferred.succeed(slow, undefined)
      yield* Fiber.join(program)
      assert.deepStrictEqual(seen, ["frame"])
    }).pipe(Effect.scoped, Effect.provide(TestCdp.layer([told])))
  }))
it.effect("those that aren't wanted go on at once, and nothing is asked of what can't be below", () =>
  Effect.gen(function*() {
    const seen: Array<string> = []
    yield* Cdp.forEachTarget(({ targetId }) => Effect.sync(() => seen.push(targetId)), { types: ["page"] })
    yield* appear("tab", { isHeld: true })
    yield* appear("worker", { type: "service_worker", isHeld: true })
    assert.deepStrictEqual([yield* on("tab"), yield* on("worker"), seen], [[letGo], [letGo], ["tab"]])
    yield* Cdp.forEachTarget(({ targetId }) => Effect.sync(() => seen.push(targetId)), { types: ["worker"] })
    yield* appear("other", { isHeld: true })
    yield* appear("inner", { type: "worker", isHeld: true, on: "on other" })
    assert.deepStrictEqual(yield* on("inner"), ["Target.setAutoAttach", letGo])
    assert.deepStrictEqual(seen, ["tab", "other", "inner"])
  }).pipe(Effect.scoped, chrome))
it.effect("a fork hears what a target said last, and why it ended, before its scope closes", () =>
  Effect.gen(function*() {
    const heardOf: Array<unknown> = []
    const note = (what: unknown) => Effect.sync(() => heardOf.push(what))
    yield* Cdp.forEachTarget(() =>
      Effect.gen(function*() {
        yield* Effect.addFinalizer((exit) => note(Exit.isFailure(exit) && Cause.squash(exit.cause)))
        const loads = yield* Cdp.subscribe(Page.loadEventFired)
        yield* Effect.forkScoped(Stream.runForEach(Stream.fromQueue(loads), ({ timestamp }) => note(timestamp)))
        yield* Effect.forkScoped(Effect.catchTag(Cdp.ended, "SessionEnded", ({ because }) => note(because)))
      })
    )
    yield* appear("tab")
    yield* quiet
    yield* TestCdp.emit(Page.loadEventFired, { timestamp: 1 }, "on tab")
    yield* TestCdp.emit(Page.loadEventFired, { timestamp: 2 }, "on tab")
    yield* TestCdp.emit(Inspector.targetCrashed, undefined, "on tab")
    yield* quiet
    assert.sameDeepMembers(heardOf, [1, 2, "crashed", new Cdp.SessionEnded({ because: "crashed" })])
  }).pipe(Effect.scoped, chrome))
it.effect("a session goes only once Chrome has done what was told last, and holds up nobody", () =>
  Effect.gen(function*() {
    const done = yield* Deferred.make<void>()
    const slow = TestCdp.reply(Page.bringToFront, () => Deferred.await(done))
    yield* Effect.gen(function*() {
      yield* Cdp.onTarget("tab", Cdp.tell(Page.bringToFront()))
      yield* quiet
      assert.notInclude(yield* lines, "Target.detachFromTarget")
      yield* Deferred.succeed(done, undefined)
      yield* quiet
      assert.deepStrictEqual(yield* lines, [
        "Target.attachToTarget",
        "Page.bringToFront @ on tab",
        "Target.detachFromTarget"
      ])
    }).pipe(Effect.provide(TestCdp.layer([slow])))
  }))
it.effect("the setup of a target that runs already begins in the moment that Chrome tells of it", () =>
  Effect.gen(function*() {
    const loads = yield* Queue.unbounded<number>()
    yield* Cdp.forEachTarget(() =>
      Effect.gen(function*() {
        const all = yield* Cdp.subscribe(Page.loadEventFired)
        yield* Queue.offer(loads, (yield* Queue.take(all)).timestamp)
      })
    )
    yield* appear("tab")
    yield* TestCdp.emit(Page.loadEventFired, { timestamp: 1 }, "on tab")
    yield* quiet
    assert.deepStrictEqual(yield* Queue.clear(loads), [1])
  }).pipe(Effect.scoped, chrome))
it.effect("a target whose setup fails or dies is let go too, and those below it are still told of", () =>
  Effect.gen(function*() {
    yield* Cdp.forEachTarget(({ targetId }) =>
      targetId === "fails" ? Effect.fail("no") : targetId === "dies" ? throws() : Network.enable()
    )
    yield* appear("fails", { isHeld: true })
    yield* quiet
    yield* appear("dies", { isHeld: true })
    yield* quiet
    yield* appear("frame", { type: "iframe", isHeld: true, on: "on fails" })
    yield* quiet
    assert.deepStrictEqual(yield* on("fails"), ["Target.setAutoAttach", letGo])
    assert.deepStrictEqual(yield* on("dies"), ["Target.setAutoAttach", letGo])
    assert.deepStrictEqual(yield* on("frame"), ["Target.setAutoAttach", "Network.enable", letGo])
  }).pipe(Effect.scoped, chrome))
it.effect("a target is let go when the program is done before its setup is, and when nobody sets it up", () =>
  Effect.gen(function*() {
    const scope = yield* Scope.make()
    yield* Effect.provideService(Cdp.forEachTarget(() => Effect.never), Scope.Scope, scope)
    yield* appear("slow", { isHeld: true })
    yield* quiet
    assert.deepStrictEqual(yield* on("slow"), ["Target.setAutoAttach"])
    yield* Scope.close(scope, Exit.void)
    assert.deepStrictEqual(yield* on("slow"), ["Target.setAutoAttach", letGo, "Target.setAutoAttach"])
    for (const { params } of Array.takeRight(yield* attachings, 2)) assert.include(params, { autoAttach: false })
    yield* appear("late", { isHeld: true })
    yield* quiet
    assert.deepStrictEqual(yield* on("late"), [letGo])
  }).pipe(chrome))
it.effect("one that answers only once it is let go is not waited for", () =>
  Effect.gen(function*() {
    // A tab that its opener can't reach. Everything here goes unanswered until it is let go.
    const free = yield* Deferred.make<void>()
    const program = Effect.gen(function*() {
      yield* Cdp.forEachTarget(() =>
        Effect.gen(function*() {
          yield* Network.enable()
          yield* Page.enable()
          yield* evaluate
        })
      )
      yield* appear("tab", { isHeld: true })
      yield* quiet
      assert.deepStrictEqual(yield* on("tab"), [
        "Target.setAutoAttach",
        "Network.enable",
        "Page.enable",
        "Runtime.evaluate",
        letGo
      ])
    })
    const later = <A>(answer: A) => Effect.as(Deferred.await(free), answer)
    yield* program.pipe(
      Effect.scoped,
      Effect.provide(TestCdp.layer([
        TestCdp.reply(Network.enable, () => later(undefined)),
        TestCdp.reply(Page.enable, () => later(undefined)),
        TestCdp.reply(Runtime.evaluate, () => later({ result: { type: "undefined" } })),
        TestCdp.reply(Runtime.runIfWaitingForDebugger, () => Effect.asVoid(Deferred.succeed(free, undefined)))
      ]))
    )
  }))
it.effect("who asks later hears of the targets that are there already, and two parts let go of one target once", () =>
  Effect.gen(function*() {
    yield* Cdp.forEachTarget(() => evaluate)
    yield* appear("tab", { isHeld: true, canAccessOpener: true })
    yield* quiet
    yield* Cdp.forEachTarget(() => Network.enable())
    yield* appear("other", { isHeld: true, canAccessOpener: true })
    yield* quiet
    assert.deepStrictEqual((yield* on("tab")).at(-1), "Network.enable")
    assert.strictEqual(Array.filter(yield* on("other"), (method) => method === letGo).length, 1)
  }).pipe(Effect.scoped, chrome))
it.effect("a target's scope closes with it, and a crashed one that is loaded again is a new one", () =>
  Effect.gen(function*() {
    const said = yield* Queue.unbounded<string>()
    yield* Cdp.forEachTarget(({ targetId }) =>
      Effect.andThen(
        Queue.offer(said, `${targetId} is here`),
        Effect.addFinalizer(() => Queue.offer(said, `${targetId} is gone`))
      )
    )
    yield* appear("tab")
    yield* quiet
    yield* TestCdp.emit(Inspector.targetCrashed, undefined, "on tab")
    yield* quiet
    yield* TestCdp.emit(Inspector.targetReloadedAfterCrash, undefined, "on tab")
    yield* quiet
    yield* TestCdp.emit(Target.detachedFromTarget, { sessionId: "on tab" })
    yield* quiet
    assert.deepStrictEqual(yield* Queue.takeAll(said), ["tab is here", "tab is gone", "tab is here", "tab is gone"])
  }).pipe(Effect.scoped, chrome))
it.effect("a session of one's own is not told of as a new target", () =>
  Effect.gen(function*() {
    const seen = yield* Queue.unbounded<string>()
    yield* Cdp.forEachTarget(({ targetId }) => Queue.offer(seen, targetId))
    yield* Effect.scoped(Effect.andThen(Cdp.attach("mine"), quiet))
    yield* appear("tab")
    yield* quiet
    yield* heard
    yield* quiet
    assert.deepStrictEqual(yield* Queue.takeAll(seen), ["tab"])
    assert.include(yield* lines, "Target.detachFromTarget")
  }).pipe(Effect.scoped, chrome))
it.effect("one that is there already doesn't hold up the program when its setup throws", () =>
  Effect.gen(function*() {
    yield* Cdp.forEachTarget(throws)
    assert.deepStrictEqual(yield* on("tab"), ["Target.setAutoAttach", letGo])
  }).pipe(
    Effect.scoped,
    Effect.provide(TestCdp.layer([
      TestCdp.reply(Target.setAutoAttach, (_, session) =>
        session === undefined ? appear("tab", { isHeld: true }) : Effect.void)
    ]))
  ))
it.effect("Chrome ends the sessions with the targets only once it has done what was told there last", () =>
  Effect.gen(function*() {
    const done = yield* Deferred.make<void>()
    yield* Effect.gen(function*() {
      const scope = yield* Scope.make()
      yield* Cdp.forEachTarget(() => Effect.addFinalizer(() => Cdp.tell(Page.bringToFront())), { types: ["page"] })
        .pipe(
          Effect.provideService(Scope.Scope, scope)
        )
      yield* appear("tab")
      yield* quiet
      yield* Scope.close(scope, Exit.void)
      yield* quiet
      const told = ["Target.setAutoAttach", "Page.bringToFront @ on tab"]
      assert.deepStrictEqual(yield* lines, told)
      yield* Deferred.succeed(done, undefined)
      yield* quiet
      assert.deepStrictEqual(yield* lines, [...told, "Target.setAutoAttach"])
    }).pipe(Effect.provide(TestCdp.layer([TestCdp.reply(Page.bringToFront, () => Deferred.await(done))])))
  }))
it.effect("the session of an attach that is under way is nobody else's", () =>
  Effect.gen(function*() {
    const answered = yield* Deferred.make<void>()
    const seen: Array<string> = []
    const slow = TestCdp.reply(Target.attachToTarget, ({ targetId }) =>
      appear(targetId).pipe(Effect.andThen(Deferred.await(answered)), Effect.as({ sessionId: `on ${targetId}` })))
    yield* Effect.gen(function*() {
      const attaching = yield* Effect.forkScoped(Cdp.attach("tab"), { startImmediately: true })
      yield* quiet
      const watching = yield* Effect.forkScoped(
        Cdp.forEachTarget(({ targetId }) =>
          Effect.sync(() =>
            seen.push(targetId)
          )
        ),
        { startImmediately: true }
      )
      yield* quiet
      yield* Deferred.succeed(answered, undefined)
      yield* Fiber.join(attaching)
      yield* Fiber.join(watching)
      yield* quiet
      assert.deepStrictEqual(seen, [])
    }).pipe(Effect.scoped, Effect.provide(TestCdp.layer([slow])))
  }))
it("nothing is kept of the sessions in a session that has gone", () => {
  const sessions = makeSessions(constVoid)
  const tell = (method: string, params: object, sessionId?: string) =>
    sessions.hear(Formatter.formatJson({ method, params, sessionId }))
  const targetInfo = { targetId: "1", type: "page", canAccessOpener: false }
  tell("Target.attachedToTarget", { sessionId: "tab", targetInfo, waitingForDebugger: false })
  tell("Target.attachedToTarget", { sessionId: "frame", targetInfo, waitingForDebugger: false }, "tab")
  assert.strictEqual(sessions.states.size, 3)
  tell("Target.detachedFromTarget", { sessionId: "tab" })
  assert.deepStrictEqual([...sessions.states.keys()], [""])
})
it.effect("it is done only once those are set up that an attach has asked for too", () =>
  Effect.gen(function*() {
    const [asked, attached, setUp] = [
      yield* Deferred.make<void>(),
      yield* Deferred.make<void>(),
      yield* Deferred.make<void>()
    ]
    const seen: Array<string> = []
    yield* Effect.gen(function*() {
      const watching = yield* Effect.forkScoped(
        Cdp.forEachTarget(({ targetId }) =>
          Effect.andThen(
            Effect.sync(() => seen.push(targetId)),
            targetId === "tab" ? Deferred.await(setUp) : Effect.void
          )
        ),
        { startImmediately: true }
      )
      const attaching = yield* Effect.forkScoped(Cdp.attach("tab"), { startImmediately: true })
      yield* quiet
      assert.deepStrictEqual(yield* lines, ["Target.setAutoAttach", "Target.attachToTarget"])
      yield* Deferred.succeed(asked, undefined)
      yield* quiet
      assert.deepStrictEqual([seen, watching.pollUnsafe()], [["other"], undefined])
      yield* Deferred.succeed(attached, undefined)
      yield* Fiber.join(attaching)
      yield* quiet
      assert.deepStrictEqual([seen, watching.pollUnsafe()], [["other", "tab"], undefined])
      yield* Deferred.succeed(setUp, undefined)
      yield* Fiber.join(watching)
    }).pipe(
      Effect.scoped,
      Effect.provide(TestCdp.layer([
        TestCdp.reply(Target.setAutoAttach, (_, session) =>
          session === undefined
            ? Deferred.await(asked).pipe(Effect.andThen(appear("tab")), Effect.andThen(appear("other")))
            : Effect.void),
        TestCdp.reply(Target.attachToTarget, () => Effect.as(Deferred.await(attached), { sessionId: "own" }))
      ]))
    )
  }))
