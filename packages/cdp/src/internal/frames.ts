/** The text of Chrome's protocol: one JSON object for each message. */
import * as Equal from "effect/Equal"
import * as Predicate from "effect/Predicate"
import { trusted } from "./trusted.ts"

const decoder = /*#__PURE__*/ new TextDecoder()
export const textOf = (frame: string | Uint8Array): string => Predicate.isString(frame) ? frame : decoder.decode(frame)

/** What Chrome sends: an answer, which has the `id` of its command, or an event, which has a `method`. */
export interface Frame {
  readonly id?: number
  readonly method?: string
  readonly params?: unknown
  readonly result?: unknown
  readonly error?: { readonly code: number; readonly message: string }
  readonly sessionId?: string
}

// pattern-exception: PAT-04 — every event is read here, and every command written. A Schema of the frame reads an event in
// 3.5 µs and Formatter.formatJson writes a command in 3.2 µs, where JSON takes 0.5 and 0.3 µs (bench: compare.ts, 100,000 events)
export const read = (text: string): Frame => {
  // @effect-diagnostics-next-line globalJson:off
  return trusted<Frame>(JSON.parse(text)) // oxlint-disable-line effecttsgo/global-json
}
export const write = (frame: object): string => {
  // @effect-diagnostics-next-line globalJson:off
  return JSON.stringify(frame) // oxlint-disable-line effecttsgo/global-json
}
/** Whether two messages say the same. */
export const isSame = (a: object, b: object): boolean => Equal.equals(a, b)
