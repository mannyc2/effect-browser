/**
 * Speaks Chrome's DevTools Protocol. Every command of the protocol is a function in the module of its domain, such as
 * `Page.navigate`, and runs on the `Session` at hand. This module has what the protocol leaves to its client: to connect, to
 * follow events, to answer what Chrome waits for, and to go from one target to the others.
 */
// The effects that a program hands over here may fail with anything, which is logged and never thrown on.
// @effect-diagnostics anyUnknownInErrorContext:off
/* oxlint-disable effecttsgo/any-unknown-in-error-context */
import type { Protocol } from "devtools-protocol"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import { identity } from "effect/Function"
import type * as HttpClient from "effect/http/HttpClient"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import type * as ChildProcess from "effect/process/ChildProcess"
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Queue from "effect/Queue"
import * as Record from "effect/Record"
import * as Redacted from "effect/Redacted"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"
import * as Socket from "effect/socket/Socket"
import * as Stream from "effect/Stream"
import * as IO from "./domains/IO.ts"
import * as Target from "./domains/Target.ts"
import { webSocketAt } from "./internal/address.ts"
import { connect } from "./internal/connection.ts"
import { type Event, keptOn, type Question } from "./internal/definitions.ts"
import { type Failure, lost, SessionEnded } from "./internal/failures.ts"
import { socketPipe } from "./internal/pipe.ts"
import { newTarget } from "./internal/questions.ts"
import { type Asked, type Holder, Session, type SessionService } from "./internal/session.ts"
import { trusted } from "./internal/trusted.ts"

export { type Command, command, type Event, event, keptOn, type Question, question } from "./internal/definitions.ts"
export { CommandRefused, type Failure, SessionEnded } from "./internal/failures.ts"
export { Session } from "./internal/session.ts"

/** Speaks to Chrome over the `Socket` at hand, whatever that is. The session is the one at the socket's other end. */
export const layer: Layer.Layer<Session, SessionEnded, Socket.Socket> = /*#__PURE__*/ Layer.fresh(
  /*#__PURE__*/ Layer.effect(Session, connect)
)

type Headers = Readonly<Record<string, string | Redacted.Redacted<string>>>
/** A hosted browser's address often has a key in it, so it can be `Redacted`. */
type Address = string | Redacted.Redacted<string>
const plain = (value: Address) => Redacted.isRedacted(value) ? Redacted.value(value) : value

/**
 * Speaks to what listens at a WebSocket address: a browser, one of its targets, or a hosted browser. `headers` need a
 * `WebSocketConstructor` that can send them, which Node's and Bun's can and a browser's can't.
 */
export const layerWebSocket = (
  url: Address,
  options?: { readonly headers?: Headers }
): Layer.Layer<Session, SessionEnded, Socket.WebSocketConstructor> =>
  Layer.provide(
    layer,
    Socket.layerWebSocket(plain(url), { headers: options?.headers && Record.map(options.headers, plain) })
  )

/**
 * Speaks to what listens at an HTTP address, such as `http://localhost:9222`: a Chrome that was started with
 * `--remote-debugging-port=9222`, or a Node program with `--inspect`, at `http://localhost:9229`.
 */
export const layerHttp = (
  address: Address,
  options?: { readonly headers?: Headers }
): Layer.Layer<Session, SessionEnded, HttpClient.HttpClient | Socket.WebSocketConstructor> =>
  Layer.unwrap(
    Effect.map(
      Effect.mapError(webSocketAt(plain(address), Record.map(options?.headers ?? {}, plain)), lost),
      (url) => layerWebSocket(url, options)
    )
  )

/**
 * Starts a Chrome and speaks to it over a pipe, so that no other program can. It ends with the scope of the layer. The command
 * needs a `--user-data-dir` of its own.
 */
export const layerPipe = (
  command: ChildProcess.StandardCommand
): Layer.Layer<Session, SessionEnded, ChildProcessSpawner.ChildProcessSpawner> =>
  Layer.provide(layer, Layer.effect(Socket.Socket, Effect.mapError(socketPipe(command), lost)))

/** Fails once the session is over, with why. It never succeeds. */
export const ended: Effect.Effect<never, SessionEnded, Session> = /*#__PURE__*/ Effect.flatMap(
  Session,
  ({ ended }) => ended
)

/**
 * Sends commands without waiting for them, in the order they are written. For what a finalizer has to say: Chrome may take its
 * time to answer, or not answer at all while a page is on its way. What goes wrong is logged.
 */
export const tell = <A, E, R>(commands: Effect.Effect<A, E, R>): Effect.Effect<void, never, R | Session> =>
  Effect.flatMap(
    Session,
    ({ scope }) => commands.pipe(logged, Effect.forkIn(scope, { startImmediately: true }), Effect.asVoid)
  )

// Events

/** Several events as one, each with its `method`. */
export interface AnyOf<A> {
  readonly methods: ReadonlyArray<string>
  readonly "~heard"?: A
}
type Heard<E> = E extends Event<infer Method, infer Params> ? { readonly method: Method; readonly params: Params }
  : never

/**
 * Several events as one, in the order that Chrome tells them, to subscribe to. With an event that Chrome waits on, such as
 * `Fetch.requestPaused`, it only looks on, and somebody else answers.
 */
export const anyOf = <const Events extends ReadonlyArray<Event<string, unknown>>>(
  ...events: Events
): AnyOf<Heard<Events[number]>> => ({ methods: Array.map(events, ({ method }) => method) })

/** What can be subscribed to. An event that Chrome waits on is to be answered: see `answer`, `hold` and `anyOf`. */
type Followed<A> = (Event<string, A> & { readonly isQuestion?: never }) | AnyOf<A>

/**
 * Hears an event from now on, until the scope closes. Ask before the command that causes it, and nothing is missed. Whatever
 * Chrome sends before the answer to a command is in the queue once that answer is there.
 *
 * The queue holds what isn't read yet, however much that is, or only the `newest` so many. It fails once the session is over.
 */
export const subscribe = <A>(
  event: Followed<A>,
  options?: { readonly newest?: number }
): Effect.Effect<Queue.Dequeue<A, SessionEnded>, never, Session | Scope.Scope> =>
  Effect.tap(
    queueOf<A>(options?.newest === undefined ? Queue.unbounded() : Queue.sliding(options.newest)),
    (queue) => into(event, queue)
  )

/**
 * Runs an effect and gives every event that comes meanwhile: the parts of what Chrome tells in many, such as a heap snapshot.
 * It ends when the effect does, and fails as it does.
 */
export const during = <A, B, E, R>(
  event: Followed<A>,
  effect: Effect.Effect<B, E, R>
): Stream.Stream<A, E | SessionEnded, Exclude<R, Scope.Scope> | Session> =>
  Stream.callback<A, E | SessionEnded, R | Session>((queue) =>
    into(event, queue).pipe(Effect.andThen(effect), Effect.andThen(Queue.end(queue)))
  )

const queueOf = <A>(queue: Effect.Effect<Queue.Queue<A, SessionEnded>>) => Effect.acquireRelease(queue, Queue.shutdown)
const into = <A, E>(event: Followed<A>, queue: Queue.Enqueue<A, E | SessionEnded>) =>
  Effect.flatMap(Session, ({ follow }) => {
    const isOne = "method" in event
    return follow(isOne ? [event.method] : event.methods, {
      tell: (params, method) => Queue.offerUnsafe(queue, trusted<A>(isOne ? params : { method, params })),
      end: (why) => Queue.failCauseUnsafe(queue, Cause.fail(why))
    })
  })

// What Chrome waits on

/**
 * Takes on every question of a kind from now on, until the scope closes, for a program that goes through them one by one. Each
 * is answered with a command, such as `Debugger.resume`. Those without an answer get the usual one when the scope closes.
 */
export const hold = <Method extends string, A>(
  question: Question<Method, A>
): Effect.Effect<Queue.Dequeue<A, SessionEnded>, never, Session | Scope.Scope> =>
  Effect.map(holding(question.method, ({ params }) => trusted<A>(params)), ({ queue }) => queue)

/**
 * Answers every question of a kind from now on, until the scope closes. The handler runs a command that answers, such as
 * `Fetch.fulfillRequest`, each in a fiber of its own. Where it is done without one, or fails, or is interrupted, Chrome gets the
 * usual answer: the request goes on, the dialog closes, the frame is acknowledged. A failure is logged as a warning.
 */
export const answer = <Method extends string, A, R>(
  question: Question<Method, A>,
  handler: (params: A) => Effect.Effect<unknown, unknown, R>
): Effect.Effect<void, never, R | Session | Scope.Scope> =>
  each(question.method, ({ params }) => handler(trusted<A>(params)))

const holding = Effect.fnUntraced(function*<A>(method: string, read: (asked: Asked) => A) {
  const session = yield* Session
  const queue = yield* queueOf<A>(Queue.unbounded())
  const holder: Holder = {
    ask: (asked) => Queue.offerUnsafe(queue, read(asked)),
    end: (why) => Queue.failCauseUnsafe(queue, Cause.fail(why))
  }
  yield* session.hold(method, holder)
  return { queue, pass: (asked: Asked) => session.pass(asked, holder) }
})
const each = Effect.fnUntraced(function*<R>(
  method: string,
  handler: (asked: Asked, letGo: Effect.Effect<void>) => Effect.Effect<unknown, unknown, R>
) {
  const { pass, queue } = yield* holding(method, identity)
  yield* Queue.take(queue).pipe(
    Effect.flatMap((asked) =>
      Effect.forkScoped(
        Effect.scoped(logged(Effect.ensuring(handler(asked, pass(asked)), pass(asked)))),
        { startImmediately: true }
      )
    ),
    Effect.forever({ disableYield: true }),
    Effect.ignore,
    Effect.forkScoped({ startImmediately: true })
  )
})

const isOver = /*#__PURE__*/ Schema.is(SessionEnded)
/** What goes wrong where nobody waits is logged, unless it is only that the session ended or that nobody wants it any more. */
const logged = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.catchCause(effect, (cause) =>
    Cause.hasInterruptsOnly(cause) || isOver(Cause.squash(cause))
      ? Effect.void
      : Effect.logWarning(cause))

// Targets

/**
 * Runs an effect on each target below the session at hand, however deep: on the browser's session every tab, popup, frame of
 * another site and worker, and on a tab's those that belong to it. Each target has its own `Session` and `Scope`, which last as
 * long as it does. Those that are there already come first. A new one waits to run its first line until the effect is done or
 * has failed, so what the effect switches on misses nothing; what is to go on longer belongs in a fork, or in the scope.
 */
export const forEachTarget = <R>(
  setup: (target: Protocol.Target.TargetInfo) => Effect.Effect<unknown, unknown, R>
): Effect.Effect<void, Failure, R | Session | Scope.Scope> => below(setup, {})

const below = <R>(
  setup: (target: Protocol.Target.TargetInfo) => Effect.Effect<unknown, unknown, R>,
  which: { readonly filter?: Protocol.Target.TargetFilter }
): Effect.Effect<void, Failure, R | Session | Scope.Scope> =>
  Effect.gen(function*() {
    yield* each(newTarget.method, (asked, letGo) => {
      const { sessionId, targetInfo } = trusted<Protocol.Target.AttachedToTargetEvent>(asked.params)
      const lives = Effect.andThen(letGo, ended)
      return Effect.flatMap(Session, ({ child }) => {
        const session = child(sessionId)
        if (session === undefined) return Effect.void
        return below(setup, targetInfo.type === "page" ? { filter: noServiceWorkers } : which).pipe(
          Effect.catchTag("CommandRefused", () => Effect.void),
          Effect.andThen(
            Effect.raceFirst(setup(targetInfo), ended).pipe(Effect.andThen(lives), Effect.scoped, logged)
          ),
          Effect.andThen(lives),
          Effect.provideService(Session, session)
        )
      })
    })
    yield* autoAttach({ autoAttach: true, waitForDebuggerOnStart: true, flatten: true, ...which })
  })
const autoAttach = /*#__PURE__*/ keptOn<[Protocol.Target.SetAutoAttachRequest], void>(
  "Target.setAutoAttach",
  { method: "Target.setAutoAttach", params: { autoAttach: false, waitForDebuggerOnStart: false, flatten: true } },
  true
)
/** The browser's session tells of every service worker. The tabs that use one would tell of it again. */
const noServiceWorkers = [
  { type: "service_worker", exclude: true },
  { type: "browser", exclude: true },
  { type: "tab", exclude: true },
  {}
]

/** Begins a session with a target that Chrome has named, such as by `Target.getTargets`. It ends when the scope closes. */
export const attach = (targetId: string): Effect.Effect<SessionService, Failure, Session | Scope.Scope> =>
  Effect.flatMap(Session, ({ attach }) => attach(targetId))

/** Runs an effect on a target that Chrome has named, on a session that ends with it. */
export const onTarget = <A, E, R>(
  targetId: string,
  effect: Effect.Effect<A, E, R>
): Effect.Effect<A, E | Failure, Exclude<R, Session> | Session> =>
  Effect.scoped(Effect.provideServiceEffect(effect, Session, attach(targetId)))

/** A new tab, as the session of what this layer is provided to. The tab closes when that is done. */
export const layerTab: Layer.Layer<Session, Failure, Session> = /*#__PURE__*/ Layer.fresh(
  /*#__PURE__*/ Layer.effect(
    Session,
    /*#__PURE__*/ Effect.acquireRelease(
      /*#__PURE__*/ Target.createTarget({ url: "about:blank" }),
      ({ targetId }) => tell(Target.closeTarget({ targetId }))
    ).pipe(/*#__PURE__*/ Effect.flatMap(({ targetId }) => attach(targetId)))
  )
)

/** What a stream handle stands for, such as `Page.printToPDF` gives, piece by piece. Chrome is told when it is done with. */
export const read = (handle: Protocol.IO.StreamHandle): Stream.Stream<Uint8Array, Failure, Session> =>
  Stream.paginate(handle, () =>
    Effect.map(IO.read({ handle }), ({ base64Encoded, data, eof }) =>
      [
        [base64Encoded === true ? Result.getOrThrow(Base64.decode(data)) : encoder.encode(data)],
        eof ? Option.none() : Option.some(handle)
      ] as const)).pipe(Stream.ensuring(tell(IO.close({ handle }))))
const encoder = /*#__PURE__*/ new TextEncoder()
