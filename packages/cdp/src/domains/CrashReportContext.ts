/**
 * This domain exposes the current state of the CrashReportContext API.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command } from "../internal/definitions.ts"

/** Returns all entries in the CrashReportContext across all frames in the page. */
export const getEntries = /*#__PURE__*/ command<[], Protocol.CrashReportContext.GetEntriesResponse>(
  "CrashReportContext.getEntries"
)
