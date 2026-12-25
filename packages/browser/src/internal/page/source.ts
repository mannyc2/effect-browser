/** Functions as source, to run in a page. */
import * as Array from "effect/Array"
import * as Formatter from "effect/Formatter"
import * as Predicate from "effect/Predicate"

/**
 * A call of a function there, with functions and JSON for its arguments. A bundler that keeps the names of functions wraps
 * them in its `__name`, which a page doesn't have.
 */
export const call = <Args extends ReadonlyArray<unknown>>(run: (...args: Args) => unknown, ...args: Args): string => {
  const given = Array.map(args, (arg) => Predicate.isFunction(arg) ? globalThis.String(arg) : Formatter.formatJson(arg))
  return `((__name) => (${globalThis.String(run)})(${Array.join(given, ", ")}))((f) => f)`
}
