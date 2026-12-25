/** Chrome's protocol over one socket: typed commands and events, and one reason for everything after a session's end. */
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Formatter from "effect/Formatter"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Queue from "effect/Queue"
import * as Schedule from "effect/Schedule"
import * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"
import * as Socket from "effect/socket/Socket"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { BrowserLost, CommandFailed, type PageGone } from "../../PageError.ts"
import { isClosed } from "../page/closed.ts"
import type { Commands, Events, Follow, Send } from "../page/pageTypes.ts"
import { trusted } from "../page/trusted.ts"

export type Failure = BrowserLost | CommandFailed | PageGone

/** One of Chrome's sessions: that of the browser itself, or of a tab. */
export interface Session {
  readonly send: Send<Failure>
  /** Sends a command without waiting for its answer, or for whether there is one. */
  readonly tell: <M extends keyof Commands>(method: M, ...params: Commands[M]["paramsType"]) => Effect.Effect<void>
  /** Runs `handle` on each event in order, before the answer to any later command. It mustn't wait for an answer itself. */
  readonly listen: <E extends keyof Events>(
    event: E,
    handle: (params: Events[E][0]) => Effect.Effect<unknown>
  ) => Effect.Effect<void, never, Scope.Scope>
  readonly on: Follow<Failure>
  /** Fails what waits for this session, and everything asked of it later. */
  readonly end: (why: Failure) => Effect.Effect<void>
  /** Fails once the session has ended. */
  readonly ended: Effect.Effect<never, Failure>
}

const readFrame = /*#__PURE__*/ Schema.decodeUnknownOption(
  /*#__PURE__*/ Schema.fromJsonString(
    /*#__PURE__*/ Schema.Struct({
      id: /*#__PURE__*/ Schema.optional(Schema.Int),
      sessionId: /*#__PURE__*/ Schema.optional(Schema.String),
      method: /*#__PURE__*/ Schema.optional(Schema.String),
      params: /*#__PURE__*/ Schema.optional(Schema.Unknown),
      result: /*#__PURE__*/ Schema.optional(Schema.Unknown),
      error: /*#__PURE__*/ Schema.optional(/*#__PURE__*/ Schema.Struct({ message: Schema.String }))
    })
  )
)

interface State {
  why: Failure | undefined
  readonly ended: Deferred.Deferred<never, Failure>
  readonly calls: Map<number, { readonly method: string; readonly reply: Deferred.Deferred<unknown, Failure> }>
  readonly handlers: Map<string, Set<(params: unknown) => Effect.Effect<unknown>>>
}
/** An input that a page closes its tab on has come there, though nobody answers. What wasn't sent by then fails. */
const end = (state: State, why: Failure): void => {
  if (state.why !== undefined) return
  state.why = why
  const failed = Exit.fail(why)
  Deferred.doneUnsafe(state.ended, failed)
  for (const { method, reply } of state.calls.values()) {
    Deferred.doneUnsafe(reply, isClosed(why) && String.startsWith(method, "Input.") ? Exit.succeed({}) : failed)
  }
}

/** Chrome's answer in the moment between two pages. It has done nothing then, so the command can be sent again. */
const isBetweenPages = (error: Failure): boolean =>
  error._tag === "CommandFailed" && error.message === "Not attached to an active page"

/** Speaks Chrome's protocol over the socket at hand, until the scope closes. */
export const connect = /*#__PURE__*/ Effect.gen(function*() {
  const socket = yield* Socket.Socket
  const scope = yield* Effect.scope
  const writer = yield* socket.writer
  const reader = yield* Effect.mapError(socket.reader, (cause) => new BrowserLost({ cause }))
  const lost = yield* Deferred.make<BrowserLost>()
  const states = new Map<string, State>()
  let loss: BrowserLost | undefined
  let last = 0

  const stateOf = (id: string): State => {
    const known = states.get(id)
    if (known !== undefined) return known
    const state: State = { why: undefined, ended: Deferred.makeUnsafe(), calls: new Map(), handlers: new Map() }
    states.set(id, state)
    if (loss !== undefined) end(state, loss)
    return state
  }

  const receive = (frame: string | Uint8Array): Effect.Effect<void> =>
    Option.match(readFrame(Predicate.isString(frame) ? frame : new TextDecoder().decode(frame)), {
      onNone: () => Effect.void,
      onSome: ({ error, id, method = "", params, result, sessionId = "" }) => {
        const { calls, handlers } = stateOf(sessionId)
        if (id === undefined) {
          return Effect.forEach(handlers.get(method) ?? [], (handle) => handle(params), {
            concurrency: 1,
            discard: true
          })
        }
        const call = calls.get(id)
        if (call === undefined) return Effect.void
        return Effect.asVoid(
          error === undefined
            ? Deferred.succeed(call.reply, result)
            : Deferred.fail(call.reply, new CommandFailed({ method: call.method, message: error.message }))
        )
      }
    })
  yield* reader.pull.pipe(
    Effect.flatMap(Effect.forEach(receive, { concurrency: 1, discard: true })),
    Effect.forever,
    Effect.catch((cause) => {
      const why = new BrowserLost({ cause })
      loss = why
      for (const state of states.values()) end(state, why)
      return Deferred.succeed(lost, why)
    }),
    Effect.forkScoped
  )

  const session = (id: string): Session => {
    const state = stateOf(id)
    const send: Session["send"] = (method, ...[params]) =>
      Effect.suspend(() => {
        if (state.why !== undefined) return Effect.fail(state.why)
        const call = ++last
        const reply = Deferred.makeUnsafe<unknown, Failure>()
        state.calls.set(call, { method, reply })
        const frame = { id: call, method, params, ...(id !== "" && { sessionId: id }) }
        return writer.write(Formatter.formatJson(frame)).pipe(
          Effect.mapError((cause) => new BrowserLost({ cause })),
          Effect.andThen(Deferred.await(reply)),
          Effect.map(trusted<Commands[typeof method]["returnType"]>),
          Effect.ensuring(Effect.sync(() => state.calls.delete(call)))
        )
      }).pipe(Effect.retry({ while: isBetweenPages, schedule: Schedule.spaced("20 millis"), times: 250 }))
    const listen: Session["listen"] = (event, handle) => {
      const own = (params: unknown) => handle(trusted(params))
      return Effect.acquireRelease(
        Effect.sync(() => {
          state.handlers.set(event, (state.handlers.get(event) ?? new Set()).add(own))
        }),
        () => Effect.sync(() => state.handlers.get(event)?.delete(own))
      )
    }
    return {
      send,
      listen,
      tell: (method, ...params) =>
        Effect.asVoid(Effect.forkIn(Effect.ignore(send(method, ...params)), scope, { startImmediately: true })),
      on: <E extends keyof Events>(event: E) =>
        Stream.callback<Events[E][0]>((queue) => listen(event, (params) => Queue.offer(queue, params))).pipe(
          Stream.interruptWhen(Deferred.await(state.ended))
        ),
      end: (why) => Effect.sync(() => end(state, why)),
      ended: Deferred.await(state.ended)
    }
  }
  return { session, lost: Deferred.await(lost) }
})
