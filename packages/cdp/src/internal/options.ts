/** What several parts of a program ask of one switch. */
import * as Array from "effect/Array"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"

const wider = (a: unknown, b: unknown): unknown => {
  if (Predicate.isBoolean(a) && Predicate.isBoolean(b)) return a || b
  if (Predicate.isNumber(a) && Predicate.isNumber(b)) return Math.max(a, b)
  return Array.isArray(a) && Array.isArray(b) ? [...a, ...b] : b
}
/**
 * The parameters that give each part at least what it asked for: more of a number, either's yes, every item of a list. A list
 * that one part leaves out, such as the patterns of `Fetch.enable`, stands for everything, so it is left out for all.
 */
export const together = (all: ReadonlyArray<object>): object =>
  Array.reduce(Array.drop(all, 1), { ...all[0] }, (so_far, next) =>
    Record.filter(
      Record.union(so_far, { ...next }, wider),
      (value, key) => !Array.isArray(value) || (key in so_far && key in next)
    ))
