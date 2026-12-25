/**
 * This domain provides commands to trigger the "Find in page" feature.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command } from "../internal/definitions.ts"

/**
 * Forwards `query` to the find-in-page facility, starting a new find session.
 * Where exactly the search starts from is implementation-specific.
 */
export const findFirst = /*#__PURE__*/ command<[params: Protocol.FindInPage.FindFirstRequest], void>(
  "FindInPage.findFirst",
  true
)

/**
 * Moves to the next match for the query passed to the most recent
 * findFirst() call.
 */
export const findNext = /*#__PURE__*/ command<[], void>("FindInPage.findNext", true)

/**
 * Moves to the previous match for the query passed to the most recent
 * findFirst() call.
 */
export const findPrev = /*#__PURE__*/ command<[], void>("FindInPage.findPrev", true)

/** Ends the current find session, if any, and clears its highlighting. */
export const stop = /*#__PURE__*/ command<[], void>("FindInPage.stop", true)
