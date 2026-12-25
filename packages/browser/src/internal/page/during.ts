/** Things that hold for as long as a scope is open. */
import * as Effect from "effect/Effect"
import type * as Scope from "effect/Scope"

/** Keeps something in a set until the scope closes. */
export const during = <A>(all: Set<A>, one: A): Effect.Effect<void, never, Scope.Scope> =>
  Effect.asVoid(Effect.acquireRelease(Effect.sync(() => all.add(one)), () => Effect.sync(() => all.delete(one))))
