/**
 * Tests a program without a Chrome: over a script, where a test says how each command is answered, or over the recording of a
 * real Chrome. Either gives a `Session` as a real one does, so all the rest is what runs in production.
 */
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import type * as PlatformError from "effect/PlatformError"
import * as Queue from "effect/Queue"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as Socket from "effect/socket/Socket"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { layer as overSocket } from "./Cdp.ts"
import * as Target from "./domains/Target.ts"
import type { Command, Event } from "./internal/definitions.ts"
import { CommandRefused, type SessionEnded } from "./internal/failures.ts"
import * as Frames from "./internal/frames.ts"
import { type Session, Traffic } from "./internal/session.ts"
import { telling } from "./internal/telling.ts"
import { trusted } from "./internal/trusted.ts"

/** A command that the program sent. */
export interface Sent {
  readonly method: string
  readonly params: unknown
  /** The session it was sent on, unless that is the first one. */
  readonly sessionId?: string
}

/** The Chrome of a test. The functions of this module of the same names use the one at hand. */
export class TestCdp extends /*#__PURE__*/ Context.Service<TestCdp, {
  readonly sent: Effect.Effect<ReadonlyArray<Sent>>
  readonly emit: <Method extends string, Params>(
    event: Event<Method, Params>,
    params: Params,
    sessionId?: string
  ) => Effect.Effect<void>
  readonly lose: Effect.Effect<void>
}>()("@effect-browser/cdp/TestCdp") {}

/** What the program sent until now, in order. */
export const sent: Effect.Effect<ReadonlyArray<Sent>, never, TestCdp> = /*#__PURE__*/ TestCdp.use(({ sent }) => sent)
/**
 * Has Chrome tell an event. In the reply to a command that is on the session of the command, and else on the first one, unless
 * another is named. That of a tab is `on` and the tab's id.
 */
export const emit = <Method extends string, Params>(
  event: Event<Method, Params>,
  params: Params,
  sessionId?: string
): Effect.Effect<void, never, TestCdp> => TestCdp.use(({ emit }) => emit(event, params, sessionId))
/** Ends the connection, as when Chrome is gone. */
export const lose: Effect.Effect<void, never, TestCdp> = /*#__PURE__*/ TestCdp.use(({ lose }) => lose)

const isRefused = /*#__PURE__*/ Schema.is(CommandRefused)

/** How a script answers one command. */
export interface Reply<out R = never> {
  readonly method: string
  readonly answer: (params: unknown, sessionId: string | undefined) => Effect.Effect<unknown, CommandRefused, R>
}
/**
 * Answers a command in a script. What the handler emits comes before the answer, as it would from Chrome. A handler that never
 * ends is a command that is never answered, and one that fails with a `CommandRefused` is one that Chrome refuses.
 */
export const reply = <Params extends ReadonlyArray<unknown>, Answer, Needs, R = never>(
  command: Command<Params, Answer, Needs>,
  answer: (params: NonNullable<Params[0]>, sessionId: string | undefined) => Effect.Effect<Answer, CommandRefused, R>
): Reply<R> => ({ method: command.method, answer: (params, sessionId) => answer(trusted(params), sessionId) })

/** Tabs, as every Chrome has them. The session of one is `on` and its id, and that of `forEachTarget` is `with` and its id. */
const tabs = (): ReadonlyArray<Reply<TestCdp>> => {
  let last = 0
  let isFollowed = false
  const sessions = new Map<string, string>()
  const begin = (how: "on" | "with", targetId: string) => {
    let sessionId = `${how} ${targetId}`
    for (let n = 2; sessions.has(sessionId); n++) sessionId = `${how} ${targetId} (${n})`
    sessions.set(sessionId, targetId)
    const targetInfo = { targetId, type: "page", title: "", url: "", attached: true, canAccessOpener: false }
    const told = { sessionId, waitingForDebugger: how === "with", targetInfo }
    return Effect.as(emit(Target.attachedToTarget, told), { targetId, sessionId })
  }
  return [
    reply(Target.setAutoAttach, ({ autoAttach }, on) =>
      Effect.sync(() => {
        if (on === undefined) isFollowed = autoAttach
      })),
    reply(Target.createTarget, () => {
      const targetId = `tab ${++last}`
      return isFollowed ? begin("with", targetId) : Effect.succeed({ targetId })
    }),
    reply(Target.attachToTarget, ({ targetId }) => begin("on", targetId)),
    reply(Target.detachFromTarget, ({ sessionId = "" }) => Effect.sync(() => void sessions.delete(sessionId))),
    reply(Target.closeTarget, ({ targetId }) => {
      const ended = Array.filter(sessions.keys(), (sessionId) => sessions.get(sessionId) === targetId)
      return Effect.forEach(ended, (sessionId) => {
        sessions.delete(sessionId)
        return emit(Target.detachedFromTarget, { sessionId })
      }, { concurrency: 1 }).pipe(Effect.as({ success: true }))
    })
  ]
}

/** A command as it goes over the connection. */
interface Asked extends Sent {
  readonly id: number
}

/** The other end of a socket: `tell` sends a message to the program, and `socketTo` hears each command that it sends. */
const farEnd = /*#__PURE__*/ Effect.gen(function*() {
  const inbox = yield* Queue.unbounded<string, Socket.SocketError>()
  const gone = new Socket.SocketError({ reason: new Socket.SocketCloseError({ code: 1006 }) })
  return {
    tell: (message: object) => Queue.offerUnsafe(inbox, Frames.write(message)),
    lose: Effect.asVoid(Queue.fail(inbox, gone)),
    socketTo: (hear: (command: Asked) => Effect.Effect<void>) => {
      const writeAll = (messages: ReadonlyArray<string | Uint8Array>) =>
        Effect.forEach(messages, (message) => hear(trusted(Frames.read(Frames.textOf(message)))), {
          concurrency: 1,
          discard: true
        })
      return Socket.make({
        reader: Effect.succeed({ pull: Queue.takeAll(inbox), upgrade: () => Effect.fail(gone) }),
        writer: Effect.succeed({
          write: (message) => Socket.isCloseEvent(message) ? Effect.void : writeAll([message]),
          writeAll
        })
      })
    }
  }
})
const refuse = ({ id, sessionId }: Asked, message: string, code = -32000) => ({
  id,
  sessionId,
  error: { code, message }
})

/**
 * A Chrome that answers as the script says. It opens and closes tabs by itself, so `Cdp.layerTab` works on it. Another command
 * that isn't in the script is answered where Chrome's answer would be empty anyway, such as that to `Page.enable`, and refused
 * where it would say something.
 */
export const layer = <R = never>(
  script: ReadonlyArray<Reply<R>>
): Layer.Layer<Session | TestCdp, SessionEnded, Exclude<R, TestCdp>> =>
  Layer.provideMerge(
    overSocket,
    Layer.effectContext(Effect.gen(function*() {
      const scope = yield* Effect.scope
      const services = yield* Effect.context<Exclude<R, TestCdp>>()
      const all: Array<Sent> = []
      const replies: ReadonlyArray<Reply<R | TestCdp>> = [...tabs(), ...script]
      const answers = Record.fromIterableWith(replies, ({ answer, method }) => [method, answer])
      const { lose, socketTo, tell } = yield* farEnd
      const socket = socketTo((asked) => {
        const { id, method, params, sessionId } = asked
        all.push({ method, params, ...(sessionId !== undefined && { sessionId }) })
        const answer = answers[method]
        if (answer === undefined) {
          return Effect.sync(() =>
            tell(
              telling.has(method)
                ? refuse(asked, `The script has no reply to ${method}.`)
                : { id, sessionId, result: {} }
            )
          )
        }
        return Effect.suspend(() => answer(params, sessionId)).pipe(
          Effect.provideService(TestCdp, {
            ...test,
            emit: (event, params, on = sessionId) => test.emit(event, params, on)
          }),
          Effect.matchCause({
            onSuccess: (result) => tell({ id, sessionId, result: result ?? {} }),
            onFailure: (cause) => {
              const error = Cause.squash(cause)
              tell(
                isRefused(error)
                  ? refuse(asked, error.why, error.code)
                  : refuse(asked, `The script failed: ${Cause.pretty(cause)}`)
              )
            }
          }),
          Effect.provide(services),
          Effect.forkIn(scope, { startImmediately: true }),
          Effect.asVoid
        )
      })
      const test = TestCdp.of({
        sent: Effect.sync(() => [...all]),
        emit: ({ method }, params, sessionId) => Effect.sync(() => tell({ method, params, sessionId })),
        lose
      })
      return Context.make(Socket.Socket, socket).pipe(Context.add(TestCdp, test))
    }))
  )

// Recordings

/**
 * Writes every message of the connections that it is provided to into a file: a line for each, with ">" before what the program
 * sent and "<" before what Chrome did. All that a page got is in it, cookies and passwords too.
 */
export const layerRecorder = (path: string): Layer.Layer<never, PlatformError.PlatformError, FileSystem.FileSystem> =>
  Layer.effect(
    Traffic,
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const lines = yield* Queue.unbounded<string, Cause.Done>()
      const writing = yield* Stream.fromQueue(lines).pipe(
        Stream.encodeText,
        Stream.run(fs.sink(path)),
        Effect.forkScoped
      )
      yield* Effect.addFinalizer(() =>
        Effect.andThen(Queue.end(lines), Effect.ignore(Fiber.join(writing), { log: true }))
      )
      return (way, message) => Queue.offerUnsafe(lines, `${way} ${message}\n`)
    })
  )

/**
 * Plays a recording back. The program has to send what it sent then, on the same sessions, though not in the same order. What
 * Chrome told then comes once the program has sent all that Chrome had heard by that time. A command that isn't in the
 * recording is refused, and the connection is lost where the recording ends.
 */
export const layerPlayback = (
  path: string
): Layer.Layer<Session, SessionEnded | PlatformError.PlatformError, FileSystem.FileSystem> =>
  Layer.provide(
    overSocket,
    Layer.effect(
      Socket.Socket,
      Effect.gen(function*() {
        const text = yield* (yield* FileSystem.FileSystem).readFileString(path)
        const all = Array.map(Array.filter(String.split(text, "\n"), String.isNonEmpty), (line) => ({
          isSent: String.startsWith(line, ">"),
          frame: Frames.read(String.slice(line, 2))
        }))
        /** The numbers that the program gives its commands now, by those it gave them then. */
        const ids = new Map<number | undefined, number>()
        let at = 0
        const { lose, socketTo, tell } = yield* farEnd
        return socketTo((asked) => {
          const same = Array.findFirst(
            all,
            ({ frame, isSent }) => isSent && !ids.has(frame.id) && Frames.isSame({ ...frame, id: asked.id }, asked)
          )
          if (Option.isNone(same)) {
            return Effect.sync(() => tell(refuse(asked, `The recording has no ${asked.method} with these parameters.`)))
          }
          ids.set(same.value.frame.id, asked.id)
          for (let next = all[at]; next !== undefined; next = all[++at]) {
            const { frame, isSent } = next
            const id = ids.get(frame.id)
            if (isSent && id === undefined) return Effect.void
            if (!isSent) tell(frame.id === undefined ? frame : { ...frame, id })
          }
          return lose
        })
      })
    )
  )
