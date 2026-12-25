/** What a program does on a session, as effects. */
import type { Protocol } from "devtools-protocol"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import { identity } from "effect/Function"
import * as Schedule from "effect/Schedule"
import type * as Scope from "effect/Scope"
import { type Failure, SessionEnded } from "./failures.ts"
import * as Frames from "./frames.ts"
import { together } from "./options.ts"
import { answered, letGo, newTarget } from "./questions.ts"
import type { Asked, Sendable, SessionService } from "./session.ts"
import { keyOf, type Sessions } from "./sessions.ts"
import { State } from "./state.ts"
import { trusted } from "./trusted.ts"

const attachToTarget: Sendable = { method: "Target.attachToTarget", answersNothing: false }

/** Chrome's answer in the moment between two pages. It has done nothing then, so the command can be sent again. */
const isBetweenPages = (error: Failure) =>
  error._tag === "CommandRefused" && error.why === "Not attached to an active page"

/** Adds something to one of a session's lists until the scope closes. */
const during = <A>(all: Map<string, Set<A>>, method: string, one: A) =>
  Effect.acquireRelease(
    Effect.sync(() => all.set(method, (all.get(method) ?? new Set()).add(one))),
    () => Effect.sync(() => all.get(method)?.delete(one))
  )

/** `scope` is that of the connection. */
export const speaking = (sessions: Sessions, state: State, scope: Scope.Scope): SessionService => {
  const { calls, decide, drop, post, settle, states } = sessions
  const { on, open } = state
  const id = state.id === "" ? undefined : state.id
  const target = state.told?.targetInfo

  const spanned = (method: string) =>
    Effect.withSpan(method, {
      kind: "client",
      attributes: { "cdp.method": method, "cdp.session": id, "cdp.target": target?.targetId }
    }, { captureStackTrace: false })
  /** Sends a command and waits for the answer. `heard` has it before anything is read that Chrome sent after it. */
  const ask = <A>({ answersNothing, method }: Sendable, params: object | undefined, heard: (answer: unknown) => A) =>
    Effect.callback<A, Failure>((resume) => {
      if (state.over !== undefined) return resume(Effect.fail(state.over))
      const id = post(state, method, params)
      calls.set(id, { state, method, done: (answer) => resume(Exit.map(answer, heard)) })
      // Chrome has what is to be done before the target's first line, and says how it went only after that line.
      if (state.isMute && !answersNothing) post(state, letGo)
      return Effect.sync(() => calls.delete(id))
    }).pipe(Effect.retry({ while: isBetweenPages, schedule: Schedule.spaced("20 millis"), times: 250 }))
  /** Answers an open question, which is answered from then on unless Chrome refuses that. */
  const reply = (command: Sendable, params: object | undefined, key: string, asked: Asked) => {
    open.delete(key)
    return ask(command, params, identity).pipe(
      Effect.tapError(() =>
        Effect.sync(() => {
          if (!open.has(key)) open.set(key, asked)
          settle(state, asked)
        })
      ),
      Effect.uninterruptible
    )
  }
  const send = (command: Sendable, params: object | undefined) =>
    Effect.suspend(() => {
      // It is sent, and done before the target's first line. If Chrome refuses it, that is known only after the line.
      if (state.isMute && command.answersNothing && command.method !== letGo) {
        return ask(command, params, identity).pipe(
          Effect.catchTags({ CommandRefused: Effect.logWarning, SessionEnded: () => Effect.void }),
          Effect.forkIn(scope, { startImmediately: true }),
          Effect.asVoid
        )
      }
      const question = answered[command.method]
      const key = question && keyOf(question, params)
      const asked = key && open.get(key)
      return key && asked ? reply(command, params, key, asked) : ask(command, params, identity)
    }).pipe(spanned(command.method))

  return {
    id,
    target,
    scope,
    ended: Deferred.await(state.ended),
    send,
    keepOn: Effect.fnUntraced(function*(command, off, params) {
      const { method } = command
      const own = { ...params }
      const wanted = () => together(on.get(method) ?? [])
      yield* Effect.acquireRelease(
        Effect.sync(() => on.set(method, [...on.get(method) ?? [], own])),
        () =>
          Effect.sync(() => {
            const before = Frames.write(wanted())
            const others = Array.filter(on.get(method) ?? [], (other) => other !== own)
            on.set(method, others)
            if (state.over !== undefined) return
            if (Array.isReadonlyArrayEmpty(others)) post(state, off.method, off.params)
            else if (Frames.write(wanted()) !== before) post(state, method, wanted())
          })
      )
      return yield* send(command, wanted())
    }),
    follow: Effect.fnUntraced(function*(methods, follower) {
      for (const method of methods) yield* during(state.followers, method, follower)
      if (state.over !== undefined) follower.end(state.over)
    }),
    hold: Effect.fnUntraced(function*(method, holder) {
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          for (const asked of [...open.values()]) if (asked.holders.delete(holder)) settle(state, asked)
        })
      )
      yield* during(state.holders, method, holder)
      if (state.over !== undefined) return holder.end(state.over)
      for (const asked of open.values()) {
        if (asked.question.method !== method) continue
        asked.holders.add(holder)
        holder.ask(asked)
      }
      if (method !== newTarget.method) return
      // The targets that run already are new to this holder too.
      for (const { isOwn, over, told } of state.children) {
        if (isOwn || over !== undefined || told === undefined || open.has(keyOf(newTarget, told))) continue
        holder.ask({ question: newTarget, params: told, holders: new Set([holder]) })
      }
    }),
    pass: (asked, holder) =>
      Effect.sync(() => {
        asked.holders.delete(holder)
        settle(state, asked)
      }),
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
      return Effect.acquireRelease(attached, (child) =>
        Effect.sync(() => {
          if (states.get(child.id) !== child) return
          if (state.over === undefined) post(state, "Target.detachFromTarget", { sessionId: child.id })
          drop(child, new SessionEnded({ because: "detached" }))
        })).pipe(Effect.map((child) => speaking(sessions, child, scope)))
    }
  }
}
