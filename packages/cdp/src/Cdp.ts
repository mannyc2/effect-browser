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
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as FiberSet from "effect/FiberSet"
import { cast, constVoid } from "effect/Function"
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
import * as Scope from "effect/Scope"
import * as Socket from "effect/socket/Socket"
import * as Stream from "effect/Stream"
import * as IO from "./domains/IO.ts"
import * as Target from "./domains/Target.ts"
import { parsed, unreached, webSocketAt } from "./internal/address.ts"
import { connect } from "./internal/connection.ts"
import { type Event, keptOn, type Question } from "./internal/definitions.ts"
import { type Failure, lost, SessionEnded } from "./internal/failures.ts"
import { socketPipe } from "./internal/pipe.ts"
import { newTarget } from "./internal/questions.ts"
import { type Follower, type Holder, IsTold, Session, type SessionService } from "./internal/session.ts"
import { trusted } from "./internal/trusted.ts"

export { type Command, command, type Event, event, keptOn, type Question } from "./internal/definitions.ts"
export { CommandRefused, type Failure, SessionEnded } from "./internal/failures.ts"
export { socketPipe } from "./internal/pipe.ts"
export { Session, type SessionService } from "./internal/session.ts"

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
): Layer.Layer<Session, SessionEnded, Socket.WebSocketConstructor> => {
  const headers = options?.headers && Record.map(options.headers, plain)
  return Layer.unwrap(
    Effect.map(
      parsed(plain(url), "ws"),
      (at) =>
        Layer.provide(layer, Socket.layerWebSocket(plain(url), { headers })).pipe(
          // A platform may also throw where it doesn't like an address.
          Layer.catchCause((cause) => Layer.effect(Session, Effect.fail(unreached(at)(Cause.squash(cause)))))
        )
    )
  )
}

/**
 * Speaks to what listens at an HTTP address, such as `http://localhost:9222`: a Chrome that was started with
 * `--remote-debugging-port=9222`, or a Node program with `--inspect`, at `http://localhost:9229`. A hosted browser's may have
 * a path, a key as in `?token=…`, or a user and a password.
 */
export const layerHttp = (
  address: Address,
  options?: { readonly headers?: Headers }
): Layer.Layer<Session, SessionEnded, HttpClient.HttpClient | Socket.WebSocketConstructor> =>
  Layer.unwrap(
    Effect.map(
      webSocketAt(plain(address), Record.map(options?.headers ?? {}, plain)),
      ({ headers, url }) => layerWebSocket(url, Record.isEmptyRecord(headers) ? {} : { headers })
    )
  )

/**
 * Starts a Chrome and speaks to it over a pipe, so that no other program can. It ends with the scope of the layer. The command
 * needs a `--user-data-dir` of its own.
 */
export const layerPipe = (
  command: ChildProcess.StandardCommand
): Layer.Layer<Session, SessionEnded, ChildProcessSpawner.ChildProcessSpawner> =>
  Layer.provide(
    layer,
    Layer.effect(Socket.Socket, socketPipe(command).pipe(Effect.map(({ socket }) => socket), Effect.mapError(lost)))
  )

/** Fails once the session is over, with why. It never succeeds. */
export const ended: Effect.Effect<never, SessionEnded, Session> = /*#__PURE__*/ Effect.flatMap(
  Session,
  ({ ended }) => ended
)

/**
 * Sends a command without waiting for it. For what a finalizer has to say: Chrome may take its time to answer, or not answer at
 * all while a page is on its way. A session that is done with goes once Chrome has answered. What goes wrong is logged.
 *
 * Of an effect with several commands, each still waits for the one before, and the end of the connection cuts it short. So tell
 * each by itself where nothing may be left out.
 */
export const tell = <A, E, R>(commands: Effect.Effect<A, E, R>): Effect.Effect<void, never, R | Session> =>
  Effect.flatMap(
    Session,
    ({ tell }) => tell(Effect.provideService(logged(commands), IsTold, true))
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
type Followed<A> =
  | (Event<string, A> & { readonly isQuestion?: "Chrome waits for an answer to this: use Cdp.answer or Cdp.hold" })
  | AnyOf<A>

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

/**
 * Runs an effect on each event from now on, until the scope closes. Each begins in the moment that the event is read, in a
 * fiber of its own: as long as it waits for nothing, it is done before the answer to a command that Chrome gave later. So what
 * it writes down, such as in a `Ref`, is up to date after each command. A failure is logged as a warning.
 */
export const listen = <A, Handled extends Any>(
  event: Followed<A>,
  handler: (params: A) => Handled
): Effect.Effect<void, never, Effect.Services<Handled> | Session | Scope.Scope> =>
  Effect.flatMap(
    running<Effect.Services<Handled>>(),
    ({ run }) => follow<A>(event, { tell: (params) => run(calling(handler, params)), end: constVoid })
  )

/** Begins effects from a plain function, at once and each in a fiber and a scope of its own, until the scope closes. */
const running = Effect.fnUntraced(function*<R>() {
  const fibers = yield* FiberSet.make()
  const run = yield* FiberSet.runtime(fibers)<R>()
  return {
    run: (effect: Effect.Effect<unknown, unknown, R>) => run(Effect.scoped(logged(effect))),
    stop: FiberSet.clear(fibers)
  }
})
const queueOf = <A>(queue: Effect.Effect<Queue.Queue<A, SessionEnded>>) => Effect.acquireRelease(queue, Queue.shutdown)
const into = <A, E>(event: Followed<A>, queue: Queue.Enqueue<A, E | SessionEnded>) =>
  follow<A>(event, {
    tell: (params) => Queue.offerUnsafe(queue, params),
    end: (why) => Queue.failCauseUnsafe(queue, Cause.fail(why))
  })
const follow = <A>(
  event: Followed<A>,
  { end, tell }: { readonly tell: (params: A) => void; readonly end: Follower["end"] }
) =>
  Effect.flatMap(Session, ({ follow }) =>
    "method" in event
      ? follow([event.method], { tell: (params) => tell(trusted<A>(params)), end })
      : follow(event.methods, { tell: (params, method) => tell(trusted<A>({ method, params })), end }))

// What Chrome waits on

/**
 * Takes on every question of a kind from now on, until the scope closes, for a program that goes through them one by one. Each
 * is answered with a command, such as `Debugger.resume`. Those without an answer get the usual one when the scope closes.
 */
export const hold = <Method extends string, A>(
  question: Question<Method, A>
): Effect.Effect<Queue.Dequeue<A, SessionEnded>, never, Session | Scope.Scope> =>
  Effect.gen(function*() {
    const { hold } = yield* Session
    const queue = yield* queueOf<A>(Queue.unbounded())
    yield* hold(question.method, {
      ask: (params) => Queue.offerUnsafe(queue, trusted<A>(params)),
      end: (why) => Queue.failCauseUnsafe(queue, Cause.fail(why))
    })
    return queue
  })

/**
 * Answers every question of a kind from now on, until the scope closes. The handler runs a command that answers, such as
 * `Fetch.fulfillRequest`, each in a fiber of its own. Where it is done without one, or fails, or is interrupted, Chrome gets the
 * usual answer: the request goes on, the dialog closes, the frame is acknowledged. A failure is logged as a warning.
 *
 * Of several parts of a program that answer the same kind, the one that came last is asked first, and the one before it only
 * where that gives no answer.
 */
export const answer = <Method extends string, A, Handled extends Any>(
  question: Question<Method, A>,
  handler: (params: A) => Handled
): Effect.Effect<void, never, Effect.Services<Handled> | Session | Scope.Scope> =>
  each(question.method, (params) => calling(handler, trusted<A>(params)))

/** Any effect, named as a whole, so that the branches of a handler may need and fail with different things. */
type Any = Effect.Effect<unknown, unknown, unknown>
const whole: <E extends Any>(effect: E) => Effect.Effect<unknown, unknown, Effect.Services<E>> = cast
/** Calls a handler inside of its effect, so that what it throws is a failure of that and of nobody else. */
const calling = <A, Handled extends Any>(handler: (params: A) => Handled, params: A) =>
  Effect.suspend(() => whole(handler(params)))

/** Runs the handler in the moment that Chrome's question is read, so what it subscribes to first misses nothing after that. */
const each = Effect.fnUntraced(function*<R>(
  method: string,
  handler: (params: unknown, pass: Effect.Effect<void>) => Effect.Effect<unknown, unknown, R>
) {
  const session = yield* Session
  const { run, stop } = yield* running<R>()
  const holder: Holder = {
    ask: (params, asked) => {
      const pass = session.pass(asked, holder)
      let fiber: Fiber.Fiber<unknown> | undefined
      asked.stop = () => fiber?.interruptUnsafe()
      fiber = run(Effect.ensuring(handler(params, pass), pass))
    },
    end: constVoid
  }
  yield* session.hold(method, holder)
  yield* Effect.addFinalizer(() => stop)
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
 * long as it does. This is done once the effect is done on those that are there already. A new one waits to run its first line
 * until the effect is done or has failed, so what the effect switches on misses nothing; what is to go on longer belongs in
 * `listen`, or in a fork. With `types`, such as `["page"]` for the tabs, the others go on at once.
 *
 * A popup that its opener can't reach answers only once it goes on. A command that gives something lets it go for that, unless
 * it is only told, as `Cdp.tell(Page.addScriptToEvaluateOnNewDocument({ source }))`.
 */
export const forEachTarget = <Setup extends Any>(
  setup: (target: Protocol.Target.TargetInfo) => Setup,
  options?: { readonly types?: ReadonlyArray<string> }
): Effect.Effect<void, Failure, Effect.Services<Setup> | Session | Scope.Scope> => {
  const { types } = options ?? {}
  return below({
    setup: (target) => types?.includes(target.type) === false ? Effect.void : calling(setup, target),
    // The browser's session tells of every tab, so there is none below another.
    isDeep: types === undefined || Array.some(types, (type) => type !== "page")
  }, {})
}
const below = <R>(
  all: {
    readonly setup: (target: Protocol.Target.TargetInfo) => Effect.Effect<unknown, unknown, R>
    readonly isDeep: boolean
  },
  which: { readonly filter?: Protocol.Target.TargetFilter }
): Effect.Effect<void, Failure, R | Session | Scope.Scope> =>
  Effect.gen(function*() {
    const { decided, tell, told } = yield* Session
    const attaching = yield* Scope.make()
    // This goes last, as Chrome ends the sessions with it, and forgets what was told on them and isn't done yet.
    yield* Effect.addFinalizer(() => tell(Effect.andThen(told, Scope.close(attaching, Exit.void))))
    /** What has to be done for the targets that are there already. */
    let first: Array<Effect.Effect<unknown>> | undefined = []
    yield* each(newTarget.method, (params, letGo) => {
      const { sessionId, targetInfo } = trusted<Protocol.Target.AttachedToTargetEvent>(params)
      // Its forks have a turn to hear what it said last, before the scope closes.
      const lives = Effect.andThen(letGo, Effect.onError(ended, () => Effect.yieldNow))
      return Effect.flatMap(Session, ({ child }) => {
        const session = child(sessionId)
        if (session === undefined) return Effect.void
        return Effect.gen(function*() {
          const within = targetInfo.type === "page" ? { filter: noServiceWorkers } : which
          // Chrome has this before what the setup sends, which needn't wait until it is answered.
          const deeper = yield* (all.isDeep ? below(all, within) : Effect.void).pipe(
            Effect.catchTag("CommandRefused", () => Effect.void),
            Effect.forkScoped({ startImmediately: true })
          )
          const isSetUp = yield* Deferred.make<void>()
          first?.push(Fiber.await(deeper), Deferred.await(isSetUp))
          yield* Effect.raceFirst(all.setup(targetInfo), ended).pipe(
            Effect.ensuring(Deferred.succeed(isSetUp, undefined)),
            Effect.andThen(lives),
            Effect.scoped,
            logged
          )
          return yield* lives
        }).pipe(Effect.provideService(Session, session))
      })
    })
    yield* autoAttach({ autoAttach: true, waitForDebuggerOnStart: true, flatten: true, ...which }).pipe(
      Scope.provide(attaching)
    )
    // By now Chrome has told of those. One that an `attach` has asked for too is told of only once that has its answer.
    yield* decided
    const there = first
    first = undefined
    yield* Effect.all(there, { concurrency: 1, discard: true })
  })
const autoAttach = /*#__PURE__*/ keptOn<[Protocol.Target.SetAutoAttachRequest], void>(
  "Target.setAutoAttach",
  { method: "Target.setAutoAttach", params: { autoAttach: false, waitForDebuggerOnStart: false, flatten: true } },
  true
)
/**
 * The browser's session tells of every service worker, and the tabs that use one would tell of it again. No other kind can be
 * left out like this: Chrome has it wait for its first line all the same, and tells nobody.
 */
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
      // Whoever waits can give up, however long Chrome takes. The tab that comes after that is closed.
      /*#__PURE__*/ Effect.forkDetach(/*#__PURE__*/ Target.createTarget({ url: "about:blank" }), {
        startImmediately: true
      }),
      (opening) => tell(Effect.flatMap(Fiber.join(opening), ({ targetId }) => Target.closeTarget({ targetId })))
    ).pipe(
      /*#__PURE__*/ Effect.flatMap(Fiber.join),
      /*#__PURE__*/ Effect.flatMap(({ targetId }) => attach(targetId))
    )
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
