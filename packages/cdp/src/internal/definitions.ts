/** What the generated files are written with: a command is a function that needs a session, an event a value to follow. */
import * as Effect from "effect/Effect"
import type * as Scope from "effect/Scope"
import type { Failure } from "./failures.ts"
import { type Sendable, Session } from "./session.ts"
import { trusted } from "./trusted.ts"

/** A command of the protocol. Called with its parameters, it is an effect that sends it and gives Chrome's answer. */
export interface Command<Params extends ReadonlyArray<unknown>, Answer, R = never> extends Sendable {
  (...params: Params): Effect.Effect<Answer, Failure, Session | R>
}
/** An event of the protocol, to follow with `Cdp.subscribe`. */
export interface Event<out Method extends string, out Params> {
  readonly method: Method
  readonly "~params"?: Params
}
/** An event that Chrome waits on until it is answered, to answer with `Cdp.answer`. */
export interface Question<out Method extends string, out Params> extends Event<Method, Params> {
  readonly isQuestion: true
}

/** Makes a command. `answersNothing` says that Chrome's answer to it is empty. */
export const command = <Params extends ReadonlyArray<unknown>, Answer>(
  method: string,
  answersNothing = false
): Command<Params, Answer> => {
  const sendable = { method, answersNothing }
  return Object.assign(
    (...params: Params) =>
      Effect.map(
        Effect.flatMap(Session, (session) => session.send(sendable, trusted<object | undefined>(params[0]))),
        trusted<Answer>
      ),
    sendable
  )
}

/** Makes a command that stays on for as long as anybody's scope that sent it is open. */
export const keptOn = <Params extends ReadonlyArray<unknown>, Answer>(
  method: string,
  off: { readonly method: string; readonly params: object },
  answersNothing = false
): Command<Params, Answer, Scope.Scope> => {
  const sendable = { method, answersNothing }
  return Object.assign(
    (...params: Params) =>
      Effect.map(
        Effect.flatMap(Session, (session) => session.keepOn(sendable, off, trusted<object | undefined>(params[0]))),
        trusted<Answer>
      ),
    sendable
  )
}

export const event = <Method extends string, Params>(method: Method): Event<Method, Params> => ({ method })
export const question = <Method extends string, Params>(method: Method): Question<Method, Params> => ({
  method,
  isQuestion: true
})
