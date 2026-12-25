/** Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it. */
import type { Protocol } from "devtools-protocol"
import { command, event } from "../internal/definitions.ts"

/**
 * Dispatches a drag event into the page.
 * @experimental
 */
export const dispatchDragEvent = /*#__PURE__*/ command<[params: Protocol.Input.DispatchDragEventRequest], void>(
  "Input.dispatchDragEvent",
  true
)

/** Dispatches a key event to the page. */
export const dispatchKeyEvent = /*#__PURE__*/ command<[params: Protocol.Input.DispatchKeyEventRequest], void>(
  "Input.dispatchKeyEvent",
  true
)

/**
 * This method emulates inserting text that doesn't come from a key press,
 * for example an emoji keyboard or an IME.
 * @experimental
 */
export const insertText = /*#__PURE__*/ command<[params: Protocol.Input.InsertTextRequest], void>(
  "Input.insertText",
  true
)

/**
 * This method sets the current candidate text for IME.
 * Use imeCommitComposition to commit the final text.
 * Use imeSetComposition with empty string as text to cancel composition.
 * @experimental
 */
export const imeSetComposition = /*#__PURE__*/ command<[params: Protocol.Input.ImeSetCompositionRequest], void>(
  "Input.imeSetComposition",
  true
)

/** Dispatches a mouse event to the page. */
export const dispatchMouseEvent = /*#__PURE__*/ command<[params: Protocol.Input.DispatchMouseEventRequest], void>(
  "Input.dispatchMouseEvent",
  true
)

/** Dispatches a touch event to the page. */
export const dispatchTouchEvent = /*#__PURE__*/ command<[params: Protocol.Input.DispatchTouchEventRequest], void>(
  "Input.dispatchTouchEvent",
  true
)

/** Cancels any active dragging in the page. */
export const cancelDragging = /*#__PURE__*/ command<[], void>("Input.cancelDragging", true)

/**
 * Emulates touch event from the mouse event parameters.
 * @experimental
 */
export const emulateTouchFromMouseEvent = /*#__PURE__*/ command<
  [params: Protocol.Input.EmulateTouchFromMouseEventRequest],
  void
>("Input.emulateTouchFromMouseEvent", true)

/** Ignores input events (useful while auditing page). */
export const setIgnoreInputEvents = /*#__PURE__*/ command<[params: Protocol.Input.SetIgnoreInputEventsRequest], void>(
  "Input.setIgnoreInputEvents",
  true
)

/**
 * Prevents default drag and drop behavior and instead emits `Input.dragIntercepted` events.
 * Drag and drop behavior can be directly controlled via `Input.dispatchDragEvent`.
 * @experimental
 */
export const setInterceptDrags = /*#__PURE__*/ command<[params: Protocol.Input.SetInterceptDragsRequest], void>(
  "Input.setInterceptDrags",
  true
)

/**
 * Synthesizes a pinch gesture over a time period by issuing appropriate touch events.
 * @experimental
 */
export const synthesizePinchGesture = /*#__PURE__*/ command<
  [params: Protocol.Input.SynthesizePinchGestureRequest],
  void
>("Input.synthesizePinchGesture", true)

/**
 * Synthesizes a scroll gesture over a time period by issuing appropriate touch events.
 * @experimental
 */
export const synthesizeScrollGesture = /*#__PURE__*/ command<
  [params: Protocol.Input.SynthesizeScrollGestureRequest],
  void
>("Input.synthesizeScrollGesture", true)

/**
 * Synthesizes a tap gesture over a time period by issuing appropriate touch events.
 * @experimental
 */
export const synthesizeTapGesture = /*#__PURE__*/ command<[params: Protocol.Input.SynthesizeTapGestureRequest], void>(
  "Input.synthesizeTapGesture",
  true
)

/**
 * Emitted only when `Input.setInterceptDrags` is enabled. Use this data with `Input.dispatchDragEvent` to
 * restore normal drag and drop behavior.
 * @experimental
 */
export const dragIntercepted = /*#__PURE__*/ event<"Input.dragIntercepted", Protocol.Input.DragInterceptedEvent>(
  "Input.dragIntercepted"
)
