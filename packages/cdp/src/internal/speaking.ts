/** What a program does on a session, as effects. */
import type { Protocol } from "devtools-protocol"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import { identity } from "effect/Function"
import type * as Scope from "effect/Scope"
import { type Failure, SessionEnded } from "./failures.ts"
import * as Frames from "./frames.ts"
import { together } from "./options.ts"
import { answered, letGo, newTarget, questions } from "./questions.ts"
import { type Asked, IsTold, type Sendable, type SessionService } from "./session.ts"
import { keyOf, type Sessions } from "./sessions.ts"
import { State } from "./state.ts"
import { trusted } from "./trusted.ts"

const attachToTarget: Sendable = { method: "Target.attachToTarget", answersNothing: false }

/** Chrome's answer in the moment between two pages. It has done nothing then, so the command can be sent again. */
const isBetweenPages = (error: Failure) =>
  error._tag === "CommandRefused" && error.why === "Not attached to an active page"
/** Sends a command again for up to five seconds while there is no page. */
const patiently = <A>(sending: Effect.Effect<A, Failure>) =>
  Effect.catchIf(
    sending,
    isBetweenPages,
    () => Effect.retry(Effect.delay(sending, "20 millis"), { while: isBetweenPages, times: 250 })
  )

/** Adds something to one of a session's lists until the scope closes. The list is a new one, so who goes through it is done. */
const during = <A>(all: Map<string, Set<A>>, method: string, one: A) =>
  Effect.acquireRelease(
    Effect.sync(() => all.set(method, new Set([...all.get(method) ?? [], one]))),
    () => Effect.sync(() => all.get(method)?.delete(one))
  )

/** `scope` is that of the connection. */
export const speaking = (sessions: Sessions, state: State, scope: Scope.Scope): SessionService => {
  const { askedFor, calls, decide, drop, hearing, isGone, next, pass, post, states } = sessions
  const { on } = state
  const id = state.id === "" ? undefined : state.id
  const target = state.told?.targetInfo

  const spanned = (method: string) =>
    Effect.withSpan(method, {
      kind: "client",
      attributes: { "cdp.method": method, "cdp.session": id, "cdp.target": target?.targetId }
    }, { captureStackTrace: false })
  /** Sends a command and waits for the answer. `heard` has it before anything is read that Chrome sent after it. */
  const ask = <A>({ method }: Sendable, params: object | undefined, heard: (answer: unknown) => A, letsGo = false) =>
    Effect.callback<A, Failure>((resume) => {
      if (state.over !== undefined) return resume(Effect.fail(state.over))
      const id = post(state, method, params)
      calls.set(id, { state, method, done: (answer) => resume(Exit.map(answer, heard)) })
      if (letsGo) post(state, letGo)
      return Effect.sync(() => calls.delete(id))
    }).pipe(patiently)
  /**
   * Answers an open question, which needs no other answer then unless Chrome refuses this one. What was said can't be taken
   * back, so whoever gave it may go before Chrome has heard it.
   */
  const reply = ({ method }: Sendable, params: object | undefined, asked: Asked) =>
    Effect.callback<unknown, Failure>((resume) => {
      const [holder] = asked.holders
      asked.isAnswered = true
      const done = (answer: Exit.Exit<unknown, Failure>) => {
        asked.isAnswered = Exit.isSuccess(answer)
        if (asked.isAnswered) states.get(asked.on)?.open.delete(asked)
        // Whoever gave it may have another. If that one is gone meanwhile, the next is asked.
        if (asked.holders[0] !== holder || holder === undefined) next(asked)
        resume(answer)
      }
      calls.set(post(state, method, params), { state, method, done })
    })
  const send = (command: Sendable, params: object | undefined) =>
    Effect.suspend(() => {
      // Chrome does it before the target's first line, but says how it went only after that. So nobody waits for an answer
      // without a word, and for any other the target has to go on.
      if (state.isMute && command.method !== letGo) {
        return command.answersNothing
          ? ask(command, params, identity).pipe(
            Effect.catchTags({ CommandRefused: Effect.logWarning, SessionEnded: () => Effect.void }),
            Effect.forkIn(scope, { startImmediately: true }),
            Effect.asVoid
          )
          : Effect.flatMap(IsTold, (isTold) => ask(command, params, identity, !isTold))
      }
      const question = answered[command.method]
      const asked = question && askedFor(state, question, params)
      return asked && state.over === undefined ? reply(command, params, asked) : ask(command, params, identity)
    }).pipe(spanned(command.method))

  return {
    id,
    target,
    ended: Deferred.await(state.ended),
    tell: (commands) =>
      Effect.map(Effect.forkIn(commands, scope, { startImmediately: true }), (fiber) => {
        state.telling.add(fiber)
        fiber.addObserver(() => state.telling.delete(fiber))
      }),
    told: Effect.suspend(() => Fiber.awaitAll(Array.flatMap([...state.children], ({ telling }) => [...telling]))),
    decided: Effect.suspend(() =>
      Effect.forEach([...state.undecided.values()], Deferred.await, { concurrency: 1, discard: true })
    ),
    send,
    keepOn: Effect.fnUntraced(function*(command, off, params) {
      const { method } = command
      const own = { ...params }
      const all = () => on.get(method) ?? []
      const leave = Effect.sync(() => {
        on.set(method, Array.filter(all(), (other) => other !== own))
      })
      yield* Effect.acquireRelease(
        Effect.sync(() => on.set(method, [...all(), own])),
        Effect.fnUntraced(function*() {
          if (!all().includes(own)) return
          const before = Frames.write(together(all()))
          yield* leave
          // Chrome keeps the session of a target that has crashed, and all that is on there.
          if (isGone(state)) return
          if (Array.isReadonlyArrayEmpty(all())) post(state, off.method, off.params)
          else if (Frames.write(together(all())) !== before) post(state, method, together(all()))
        })
      )
      // What Chrome refuses isn't on, and mustn't spoil what others ask for later.
      return yield* Effect.tapError(send(command, together(all())), () => leave)
    }),
    follow: Effect.fnUntraced(function*(methods, follower) {
      for (const method of methods) yield* during(state.followers, method, follower)
      if (state.over !== undefined) follower.end(state.over)
    }),
    hold: Effect.fnUntraced(function*(method, holder) {
      const open = () => Array.flatMap(hearing(state, questions[method]), ({ open }) => [...open])
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          for (const asked of open()) pass(asked, holder)
        })
      )
      yield* during(state.holders, method, holder)
      if (state.over !== undefined) return holder.end(state.over)
      for (const asked of open()) {
        if (asked.question.method === method) asked.holders.push(holder)
      }
      if (method !== newTarget.method) return
      // The targets that run already are new to this holder too, unless one may turn out to be the session of an `attach`.
      for (const { isOwn, over, told } of state.children) {
        if (isOwn || over !== undefined || told === undefined || state.undecided.has(told)) continue
        if (askedFor(state, newTarget, told) !== undefined) continue
        const key = keyOf(newTarget, told)
        holder.ask({ on: state.id, key, question: newTarget, params: told, holders: [holder], isAnswered: false })
      }
    }),
    pass: (asked, holder) => Effect.sync(() => pass(asked, holder)),
    child: (id) => {
      const child = states.get(id)
      return child && speaking(sessions, child, scope)
    },
    attach: (targetId) => {
      const attached = Effect.suspend(() => {
        state.attaching = [...state.attaching, targetId]
        return ask(attachToTarget, { targetId, flatten: true }, (answer) => {
          const { sessionId } = trusted<Protocol.Target.AttachToTargetResponse>(answer)
          return decide(state, targetId, sessionId) ?? new State(sessionId, state)
        })
      }).pipe(Effect.tapError(() => Effect.sync(() => decide(state, targetId))), spanned(attachToTarget.method))
      const detach = (child: State) => {
        if (states.get(child.id) !== child) return
        if (state.over === undefined) post(state, "Target.detachFromTarget", { sessionId: child.id })
        drop(child, new SessionEnded({ because: "detached" }))
      }
      // Whoever waits can give up, however long Chrome takes. The session that comes after that ends at once.
      return Effect.acquireRelease(
        Effect.forkDetach(attached, { startImmediately: true }),
        (attaching) =>
          Fiber.join(attaching).pipe(
            // Chrome may forget a command that it hasn't come to when its session goes.
            Effect.tap((child) => Fiber.awaitAll(child.telling)),
            Effect.map(detach),
            Effect.ignore,
            Effect.forkIn(scope, { startImmediately: true })
          )
      ).pipe(Effect.flatMap(Fiber.join), Effect.map((child) => speaking(sessions, child, scope)))
    }
  }
}
