/**
 * EventBreakpoints permits setting JavaScript breakpoints on operations and events
 * occurring in native code invoked from JavaScript. Once breakpoint is hit, it is
 * reported through Debugger domain, similarly to regular breakpoints being hit.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command } from "../internal/definitions.ts"

/** Sets breakpoint on particular native event. */
export const setInstrumentationBreakpoint = /*#__PURE__*/ command<
  [params: Protocol.EventBreakpoints.SetInstrumentationBreakpointRequest],
  void
>("EventBreakpoints.setInstrumentationBreakpoint", true)

/** Removes breakpoint on particular native event. */
export const removeInstrumentationBreakpoint = /*#__PURE__*/ command<
  [params: Protocol.EventBreakpoints.RemoveInstrumentationBreakpointRequest],
  void
>("EventBreakpoints.removeInstrumentationBreakpoint", true)

/** Removes all breakpoints */
export const disable = /*#__PURE__*/ command<[], void>("EventBreakpoints.disable", true)
