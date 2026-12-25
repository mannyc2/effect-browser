/** The connection to Chrome, over a made-up socket. */
import { assert, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as Formatter from "effect/Formatter"
import * as Option from "effect/Option"
import * as Queue from "effect/Queue"
import * as Schema from "effect/Schema"
import * as Socket from "effect/socket/Socket"
import * as Stream from "effect/Stream"
import * as TestClock from "effect/testing/TestClock"
import { connect } from "../src/internal/chrome/cdp.ts"
import * as Pictures from "../src/internal/chrome/pictures.ts"
import * as Requests from "../src/internal/chrome/requests.ts"
import { block } from "../src/internal/page/requests.ts"
import { trusted } from "../src/internal/page/trusted.ts"

const readAsked = /*#__PURE__*/ Schema.decodeUnknownEffect(
  /*#__PURE__*/ Schema.fromJsonString(/*#__PURE__*/ Schema.Struct({ id: Schema.Int, method: Schema.String }))
)
/** A Chrome that gives these answers, one to each command, and the last to all others, or none. */
const chrome = Effect.fnUntraced(function*(answers: Array.NonEmptyReadonlyArray<object | undefined>) {
  const frames = yield* Queue.unbounded<string>()
  const asked: Array<string> = []
  const write = Effect.fnUntraced(function*(chunk: unknown) {
    const { id, method } = yield* Effect.orDie(readAsked(chunk))
    const answer = Option.getOrElse(Array.get(answers, asked.length), () => Array.lastNonEmpty(answers))
    asked.push(method)
    if (answer !== undefined) yield* Queue.offer(frames, Formatter.formatJson({ id, ...answer }))
  })
  const socket = Socket.make({
    reader: Effect.succeed({ pull: Effect.map(Queue.take(frames), Array.of), upgrade: () => Effect.void }),
    writer: Effect.succeed({ write, writeAll: Effect.forEach(write, { concurrency: 1, discard: true }) })
  })
  const { session } = yield* Effect.provideService(connect, Socket.Socket, socket)
  const tell = (method: string, params: object) => Queue.offer(frames, Formatter.formatJson({ method, params }))
  return { asked, tell, session: session("") }
})

it.live("asks again in the moment between two pages, when Chrome has done nothing, but not after another failure", () =>
  Effect.gen(function*() {
    const between = { error: { message: "Not attached to an active page" } }
    const { asked, session } = yield* chrome([between, between, { result: {} }, { error: { message: "No." } }])
    yield* session.send("Page.startScreencast", {})
    const { message } = yield* Effect.flip(session.send("Page.navigate", { url: "https://a.example" }))
    assert.deepStrictEqual([asked.length, message], [4, "No."])
  }).pipe(Effect.scoped))

/** What the pictures ask of a document. Another takes its place after `goes`. */
const document = (goes: Effect.Effect<void> = Effect.never) => ({
  ask: () => Effect.succeed(trusted<never>({ box: { x: 0, y: 0, width: 4, height: 3 }, ratio: 1 })),
  begun: () => goes
})

it.live("live pictures can be given up, though Chrome answers nothing while a page is on its way", () =>
  Effect.gen(function*() {
    const { asked, session } = yield* chrome([undefined])
    const { screencast } = yield* Pictures.make(session, document(), Effect.void)
    yield* screencast.pipe(Stream.runDrain, Effect.timeoutOption("30 millis"))
    assert.deepStrictEqual(asked, ["Page.startScreencast", "Page.stopScreencast"])
  }).pipe(Effect.scoped))

it.effect("live pictures are on the program's clock, however late each one comes", () =>
  Effect.gen(function*() {
    const { session, tell } = yield* chrome([{ result: {} }])
    const { screencast } = yield* Pictures.make(session, document(), Effect.void)
    const seen = yield* Queue.unbounded<number>()
    yield* screencast.pipe(
      Stream.runForEach(({ shownAt }) => Queue.offer(seen, DateTime.toEpochMillis(shownAt))),
      Effect.forkScoped({ startImmediately: true })
    )
    /** Chrome's clock is years behind. */
    const shows = Effect.fnUntraced(function*(at: number, late: number) {
      yield* TestClock.setTime(1e12 + at + late)
      const metadata = { timestamp: at / 1000, deviceWidth: 4, deviceHeight: 3 }
      yield* tell("Page.screencastFrame", { data: "/9g=", metadata, sessionId: 1 })
      return (yield* Queue.take(seen)) - 1e12
    })
    assert.deepStrictEqual([yield* shows(0, 90), yield* shows(100, 20), yield* shows(200, 300)], [90, 120, 220])
  }).pipe(Effect.scoped))

it.live("asks for a picture again where the page has drawn nothing yet, or went away meanwhile", () =>
  Effect.gen(function*() {
    const blank = { error: { message: "Unable to capture screenshot" } }
    const { asked, session } = yield* chrome([blank, undefined, { result: { data: "/9g=" } }])
    const { screenshot } = yield* Pictures.make(session, document(Effect.sleep("60 millis")), Effect.void)
    const { data } = yield* screenshot(undefined, 1)
    assert.deepStrictEqual([data.length, asked.length], [2, 3])
  }).pipe(Effect.scoped, Effect.timeout("2 seconds")))

it.effect("the end of the last rule loses no request that is under way", () =>
  Effect.gen(function*() {
    const { asked, session } = yield* chrome([{ result: {} }])
    const add = yield* Requests.make(session)
    yield* Effect.scoped(add("*", () => Effect.succeed(block)))
    assert.deepStrictEqual(asked, ["Fetch.enable", "Fetch.enable"])
  }).pipe(Effect.scoped))
