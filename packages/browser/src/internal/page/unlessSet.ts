/** Defaults of our own for a part of a program. */
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"

/** Gives an effect a reference's value, unless the program around it has set one. */
export const unlessSet = <S>(part: Context.Reference<S>, value: S) => <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.updateContext(effect, (around: Context.Context<R>) =>
    // `Context.getOption` gives the reference's default where none is set, so it can't tell.
    around.mapUnsafe.has(part.key) ? around : Context.add(around, part, value))
