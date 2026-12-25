/** What Chrome sends. */
import { cast } from "effect/Function"

/**
 * What Chrome sends is as its own protocol says, and a value from a newer Chrome is no error. So nothing is checked: a check of
 * every answer would only repeat the protocol, at several times the cost of reading it.
 */
export const trusted: <A>(sent: unknown) => A = cast
