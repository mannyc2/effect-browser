/** Failures in words. */
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Option from "effect/Option"

/** What went wrong first, in its own words. */
export const why = <E>(cause: Cause.Cause<E>): string =>
  Option.match(Array.head(Cause.prettyErrors(cause)), { onNone: () => "", onSome: ({ message }) => message })
