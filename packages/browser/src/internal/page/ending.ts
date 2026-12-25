/** What is said to a browser when a scope ends. */
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"

/**
 * Does something at the end of a scope, where nobody can interrupt it, and waits three seconds for that at most: a connection
 * may be silent without having ended. What takes longer goes on by itself, for as long as there is a browser.
 */
export const ending = <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<void, never, R> =>
  Effect.forkDetach(effect, { startImmediately: true }).pipe(
    Effect.flatMap((doing) => Effect.timeoutOption(Fiber.await(doing), "3 seconds")),
    Effect.asVoid
  )
