/** The session at hand, and the few things that everything in `Cdp` is made of. */
import type { Protocol } from "devtools-protocol"
import * as Context from "effect/Context"
import type * as Effect from "effect/Effect"
import { constFalse, constUndefined } from "effect/Function"
import type * as Scope from "effect/Scope"
import type { Failure, SessionEnded } from "./failures.ts"
import type { Question } from "./questions.ts"

/** What of a command its sending depends on. */
export interface Sendable {
  readonly method: string
  /** Chrome answers it with nothing, so who sent it learns nothing by waiting. */
  readonly answersNothing: boolean
}

/** Something that hears events. It is told in the order Chrome told, and can't hold up anybody. */
export interface Follower {
  readonly tell: (params: unknown, method: string) => void
  /** Nothing more comes. */
  readonly end: (why: SessionEnded) => void
}

/** A question of Chrome's that hasn't got its answer yet. */
export interface Asked {
  readonly question: Question
  readonly params: unknown
  /** Who may still answer it, first the one who is asked now. Once nobody is left, it gets the usual answer. */
  readonly holders: Array<Holder>
  /** An answer is on its way, which Chrome may still refuse. */
  isAnswered: boolean
}
export interface Holder {
  readonly ask: (asked: Asked) => void
  readonly end: (why: SessionEnded) => void
}

export interface SessionService {
  /** Chrome's name for it. The first session of a connection has none. */
  readonly id: string | undefined
  /** What it speaks to, as Chrome told of it when the session began. Of the first session that isn't known. */
  readonly target: Protocol.Target.TargetInfo | undefined
  readonly ended: Effect.Effect<never, SessionEnded>
  /** Runs what sends commands without waiting for it. The session goes only once that is done. */
  readonly tell: <A, R>(commands: Effect.Effect<A, never, R>) => Effect.Effect<void, never, R>
  readonly send: (command: Sendable, params: object | undefined) => Effect.Effect<unknown, Failure>
  /** Sends `on` with what everybody who has it on asked for, and `off` once nobody has. */
  readonly keepOn: (
    on: Sendable,
    off: { readonly method: string; readonly params: object },
    params: object | undefined
  ) => Effect.Effect<unknown, Failure, Scope.Scope>
  readonly follow: (methods: ReadonlyArray<string>, follower: Follower) => Effect.Effect<void, never, Scope.Scope>
  /** Has a holder answer a kind of question: the ones that wait already, and all to come. */
  readonly hold: (method: string, holder: Holder) => Effect.Effect<void, never, Scope.Scope>
  /** A holder gives no answer to this one. */
  readonly pass: (asked: Asked, holder: Holder) => Effect.Effect<void>
  /** The session that Chrome told of with this id, if it is still there. */
  readonly child: (id: string) => SessionService | undefined
  /** A session of one's own with a target, which nobody else is told of. */
  readonly attach: (targetId: string) => Effect.Effect<SessionService, Failure, Scope.Scope>
}

/**
 * One of Chrome's sessions: of the browser itself, of a tab, a frame, a worker, or of a Node program. Every command runs on
 * the session at hand, and every event is of that session.
 */
export class Session
  extends /*#__PURE__*/ Context.Service<Session, SessionService>()("@effect-browser/cdp/Cdp/Session")
{}

/** Whether nobody waits for the answers to the commands of an effect, so a target needn't go on for their sake. */
export const IsTold = /*#__PURE__*/ Context.Reference<boolean>("@effect-browser/cdp/internal/IsTold", {
  defaultValue: constFalse
})

/** Hears every message of a connection, ">" as it goes out and "<" as it comes in, for a recording. Usually nobody does. */
export const Traffic = /*#__PURE__*/ Context.Reference<((way: ">" | "<", message: string) => void) | undefined>(
  "@effect-browser/cdp/internal/Traffic",
  { defaultValue: constUndefined }
)
