/**
 * DOM debugging allows setting breakpoints on particular DOM operations and events. JavaScript
 * execution will stop on these operations as if there was a regular breakpoint set.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 */
import type { Protocol } from "devtools-protocol"
import { command } from "../internal/definitions.ts"

/** Returns event listeners of the given object. */
export const getEventListeners = /*#__PURE__*/ command<
  [params: Protocol.DOMDebugger.GetEventListenersRequest],
  Protocol.DOMDebugger.GetEventListenersResponse
>("DOMDebugger.getEventListeners")

/** Removes DOM breakpoint that was set using `setDOMBreakpoint`. */
export const removeDOMBreakpoint = /*#__PURE__*/ command<
  [params: Protocol.DOMDebugger.RemoveDOMBreakpointRequest],
  void
>("DOMDebugger.removeDOMBreakpoint", true)

/** Removes breakpoint on particular DOM event. */
export const removeEventListenerBreakpoint = /*#__PURE__*/ command<
  [params: Protocol.DOMDebugger.RemoveEventListenerBreakpointRequest],
  void
>("DOMDebugger.removeEventListenerBreakpoint", true)

/**
 * Removes breakpoint on particular native event.
 * @deprecated
 * @experimental
 */
export const removeInstrumentationBreakpoint = /*#__PURE__*/ command<
  [params: Protocol.DOMDebugger.RemoveInstrumentationBreakpointRequest],
  void
>("DOMDebugger.removeInstrumentationBreakpoint", true)

/** Removes breakpoint from XMLHttpRequest. */
export const removeXHRBreakpoint = /*#__PURE__*/ command<
  [params: Protocol.DOMDebugger.RemoveXHRBreakpointRequest],
  void
>("DOMDebugger.removeXHRBreakpoint", true)

/**
 * Sets breakpoint on particular CSP violations.
 * @experimental
 */
export const setBreakOnCSPViolation = /*#__PURE__*/ command<
  [params: Protocol.DOMDebugger.SetBreakOnCSPViolationRequest],
  void
>("DOMDebugger.setBreakOnCSPViolation", true)

/** Sets breakpoint on particular operation with DOM. */
export const setDOMBreakpoint = /*#__PURE__*/ command<[params: Protocol.DOMDebugger.SetDOMBreakpointRequest], void>(
  "DOMDebugger.setDOMBreakpoint",
  true
)

/** Sets breakpoint on particular DOM event. */
export const setEventListenerBreakpoint = /*#__PURE__*/ command<
  [params: Protocol.DOMDebugger.SetEventListenerBreakpointRequest],
  void
>("DOMDebugger.setEventListenerBreakpoint", true)

/**
 * Sets breakpoint on particular native event.
 * @deprecated
 * @experimental
 */
export const setInstrumentationBreakpoint = /*#__PURE__*/ command<
  [params: Protocol.DOMDebugger.SetInstrumentationBreakpointRequest],
  void
>("DOMDebugger.setInstrumentationBreakpoint", true)

/** Sets breakpoint on XMLHttpRequest. */
export const setXHRBreakpoint = /*#__PURE__*/ command<[params: Protocol.DOMDebugger.SetXHRBreakpointRequest], void>(
  "DOMDebugger.setXHRBreakpoint",
  true
)
