/** What became of a page, in the lines that a model has read. */
import * as Array from "effect/Array"
import * as String from "effect/String"
import { format } from "../../Outline.ts"
import type { Outline } from "../page/outlineTypes.ts"
import { limited } from "../page/text.ts"

/** Every line of a page, its title first. */
export const linesOf = (outline: Outline): ReadonlyArray<string> =>
  String.split(format(outline, { maxLength: Infinity }), "\n")

/** The lines that aren't among those known. One that shows twice has to be known twice. */
const unknown = (lines: ReadonlyArray<string>, known: ReadonlyArray<string>): ReadonlyArray<string> => {
  const left = new Map<string, number>()
  for (const line of known) left.set(line, (left.get(line) ?? 0) + 1)
  return Array.filter(lines, (line) => {
    const count = left.get(line) ?? 0
    left.set(line, count - 1)
    return count <= 0
  })
}
const refIn = (line: string) => /^\[e\d+ /.exec(line)?.[0]

/** The lines that came and that went, or the whole of a new page. What is there now comes first, as it may be cut. */
export const difference = (before: Outline, after: Outline): string => {
  if (before.root.ref !== after.root.ref) return format(after)
  const old = linesOf(before)
  const now = linesOf(after)
  // Of a control that changed, how it is now is enough.
  const refs = new Set(Array.map(now, refIn))
  const went = Array.filter(unknown(old, now), (line) => {
    const ref = refIn(line)
    return ref === undefined || !refs.has(ref)
  })
  const lines = [
    ...Array.map(unknown(now, old), (line) => `+ ${line}`),
    ...Array.map(went, (line) => `- ${line}`)
  ]
  return lines.length > now.length ? format(after) : limited(Array.join(lines, "\n"), 8000)
}
