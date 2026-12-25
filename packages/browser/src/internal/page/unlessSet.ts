/** Defaults of our own for a part of a program. */
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"

/** Gives an effect a reference's value, unless the program around it has set one. */
export const unlessSet = <S>(part: Context.Reference<S>, value: S) => <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.updateContext(
    effect,
    (around: Context.Context<R>) =>
      Context.getOrUndefined(around, part) === undefined ? Context.add(around, part, value) : around
  )
