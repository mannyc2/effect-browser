/** Functions as source, to run in a page. */
import * as Array from "effect/Array"
import * as Formatter from "effect/Formatter"
import * as Predicate from "effect/Predicate"

/** Shows as source what a bundler makes of a function with a name. */
const probe = () => {
  const named = () => ""
  return named
}
/**
 * What a bundler that keeps the names of functions wraps them in, as the source of `probe` tells: `__name`, or a shorter
 * one where it also makes names short.
 */
export const wrapperIn = (source: string): string =>
  /([\w$]+)\((?:\(\)\s*=>[^,]*|function[^,]*|[\w$]+),\s*["'`]named["'`]\)/.exec(source)?.[1] ?? "__name"

/** A call of a function there, with functions and JSON for its arguments. A page doesn't have the bundler's wrapper. */
export const call = <Args extends ReadonlyArray<unknown>>(run: (...args: Args) => unknown, ...args: Args): string => {
  const given = Array.map(args, (arg) => Predicate.isFunction(arg) ? globalThis.String(arg) : Formatter.formatJson(arg))
  const wrapper = wrapperIn(globalThis.String(probe))
  return `((${wrapper}) => (${globalThis.String(run)})(${Array.join(given, ", ")}))((f) => f)`
}
