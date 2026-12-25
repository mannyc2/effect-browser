/** The connection to Chrome, over a made-up socket. */
import { assert, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Formatter from "effect/Formatter"
import * as Queue from "effect/Queue"
import * as Schema from "effect/Schema"
import * as Socket from "effect/socket/Socket"
import * as Stream from "effect/Stream"
import { connect } from "../src/internal/chrome/cdp.ts"
import * as Pictures from "../src/internal/chrome/pictures.ts"
import * as Requests from "../src/internal/chrome/requests.ts"
import { block } from "../src/internal/page/requests.ts"

const readAsked = /*#__PURE__*/ Schema.decodeUnknownEffect(
  /*#__PURE__*/ Schema.fromJsonString(/*#__PURE__*/ Schema.Struct({ id: Schema.Int, method: Schema.String }))
)
/** A Chrome that gives these answers, one to each command, and the last to all others, or none. */
const chrome = Effect.fnUntraced(function*(answers: Array.NonEmptyReadonlyArray<object | undefined>) {
  const frames = yield* Queue.unbounded<string>()
  const asked: Array<string> = []
  const write = Effect.fnUntraced(function*(chunk: unknown) {
    const { id, method } = yield* Effect.orDie(readAsked(chunk))
    const answer = answers[asked.length] ?? Array.lastNonEmpty(answers)
    asked.push(method)
    if (answer !== undefined) yield* Queue.offer(frames, Formatter.formatJson({ id, ...answer }))
  })
  const socket = Socket.make({
    reader: Effect.succeed({ pull: Effect.map(Queue.take(frames), Array.of), upgrade: () => Effect.void }),
    writer: Effect.succeed({ write, writeAll: Effect.forEach(write, { concurrency: 1, discard: true }) })
  })
  const { session } = yield* Effect.provideService(connect, Socket.Socket, socket)
  return { asked, session: session("") }
})

it.live("asks again in the moment between two pages, when Chrome has done nothing, but not after another failure", () =>
  Effect.gen(function*() {
    const between = { error: { message: "Not attached to an active page" } }
    const { asked, session } = yield* chrome([between, between, { result: {} }, { error: { message: "No." } }])
    yield* session.send("Page.startScreencast", {})
    const { message } = yield* Effect.flip(session.send("Page.navigate", { url: "https://a.example" }))
    assert.deepStrictEqual([asked.length, message], [4, "No."])
  }).pipe(Effect.scoped))

it.live("live pictures can be given up, though Chrome answers nothing while a page is on its way", () =>
  Effect.gen(function*() {
    const { asked, session } = yield* chrome([undefined])
    const { screencast } = yield* Pictures.make(session, Effect.void)
    yield* screencast.pipe(Stream.runDrain, Effect.timeoutOption("30 millis"))
    assert.deepStrictEqual(asked, ["Page.startScreencast", "Page.stopScreencast"])
  }).pipe(Effect.scoped))

it.effect("the end of the last rule loses no request that is under way", () =>
  Effect.gen(function*() {
    const { asked, session } = yield* chrome([{ result: {} }])
    const add = yield* Requests.make(session)
    yield* Effect.scoped(add("*", () => Effect.succeed(block)))
    assert.deepStrictEqual(asked, ["Fetch.enable", "Fetch.enable"])
  }).pipe(Effect.scoped))
