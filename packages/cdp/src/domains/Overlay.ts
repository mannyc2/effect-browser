/**
 * This domain provides various functionality related to drawing atop the inspected page.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command, event, keptOn } from "../internal/definitions.ts"

/** Disables domain notifications. */
export const disable = /*#__PURE__*/ command<[], void>("Overlay.disable", true)

/**
 * Enables domain notifications.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const enable = /*#__PURE__*/ keptOn<[], void>("Overlay.enable", { method: "Overlay.disable", params: {} }, true)

/** For testing. */
export const getHighlightObjectForTest = /*#__PURE__*/ command<
  [params: Protocol.Overlay.GetHighlightObjectForTestRequest],
  Protocol.Overlay.GetHighlightObjectForTestResponse
>("Overlay.getHighlightObjectForTest")

/** For Persistent Grid testing. */
export const getGridHighlightObjectsForTest = /*#__PURE__*/ command<
  [params: Protocol.Overlay.GetGridHighlightObjectsForTestRequest],
  Protocol.Overlay.GetGridHighlightObjectsForTestResponse
>("Overlay.getGridHighlightObjectsForTest")

/** For Source Order Viewer testing. */
export const getSourceOrderHighlightObjectForTest = /*#__PURE__*/ command<
  [params: Protocol.Overlay.GetSourceOrderHighlightObjectForTestRequest],
  Protocol.Overlay.GetSourceOrderHighlightObjectForTestResponse
>("Overlay.getSourceOrderHighlightObjectForTest")

/** Hides any highlight. */
export const hideHighlight = /*#__PURE__*/ command<[], void>("Overlay.hideHighlight", true)

/**
 * Highlights owner element of the frame with given id.
 * Deprecated: Doesn't work reliably and cannot be fixed due to process
 * separation (the owner node might be in a different process). Determine
 * the owner node in the client and use highlightNode.
 * @deprecated
 */
export const highlightFrame = /*#__PURE__*/ command<[params: Protocol.Overlay.HighlightFrameRequest], void>(
  "Overlay.highlightFrame",
  true
)

/**
 * Highlights DOM node with given id or with the given JavaScript object wrapper. Either nodeId or
 * objectId must be specified.
 */
export const highlightNode = /*#__PURE__*/ command<[params: Protocol.Overlay.HighlightNodeRequest], void>(
  "Overlay.highlightNode",
  true
)

/** Highlights given quad. Coordinates are absolute with respect to the main frame viewport. */
export const highlightQuad = /*#__PURE__*/ command<[params: Protocol.Overlay.HighlightQuadRequest], void>(
  "Overlay.highlightQuad",
  true
)

/**
 * Highlights given rectangle. Coordinates are absolute with respect to the main frame viewport.
 * Issue: the method does not handle device pixel ratio (DPR) correctly.
 * The coordinates currently have to be adjusted by the client
 * if DPR is not 1 (see crbug.com/437807128).
 */
export const highlightRect = /*#__PURE__*/ command<[params: Protocol.Overlay.HighlightRectRequest], void>(
  "Overlay.highlightRect",
  true
)

/**
 * Highlights the source order of the children of the DOM node with given id or with the given
 * JavaScript object wrapper. Either nodeId or objectId must be specified.
 */
export const highlightSourceOrder = /*#__PURE__*/ command<[params: Protocol.Overlay.HighlightSourceOrderRequest], void>(
  "Overlay.highlightSourceOrder",
  true
)

/**
 * Enters the 'inspect' mode. In this mode, elements that user is hovering over are highlighted.
 * Backend then generates 'inspectNodeRequested' event upon element selection.
 */
export const setInspectMode = /*#__PURE__*/ command<[params: Protocol.Overlay.SetInspectModeRequest], void>(
  "Overlay.setInspectMode",
  true
)

/** Highlights owner element of all frames detected to be ads. */
export const setShowAdHighlights = /*#__PURE__*/ command<[params: Protocol.Overlay.SetShowAdHighlightsRequest], void>(
  "Overlay.setShowAdHighlights",
  true
)

export const setPausedInDebuggerMessage = /*#__PURE__*/ command<
  [params?: Protocol.Overlay.SetPausedInDebuggerMessageRequest],
  void
>("Overlay.setPausedInDebuggerMessage", true)

/** Requests that backend shows debug borders on layers */
export const setShowDebugBorders = /*#__PURE__*/ command<[params: Protocol.Overlay.SetShowDebugBordersRequest], void>(
  "Overlay.setShowDebugBorders",
  true
)

/** Requests that backend shows the FPS counter */
export const setShowFPSCounter = /*#__PURE__*/ command<[params: Protocol.Overlay.SetShowFPSCounterRequest], void>(
  "Overlay.setShowFPSCounter",
  true
)

/** Highlight multiple elements with the CSS Grid overlay. */
export const setShowGridOverlays = /*#__PURE__*/ command<[params: Protocol.Overlay.SetShowGridOverlaysRequest], void>(
  "Overlay.setShowGridOverlays",
  true
)

export const setShowFlexOverlays = /*#__PURE__*/ command<[params: Protocol.Overlay.SetShowFlexOverlaysRequest], void>(
  "Overlay.setShowFlexOverlays",
  true
)

export const setShowScrollSnapOverlays = /*#__PURE__*/ command<
  [params: Protocol.Overlay.SetShowScrollSnapOverlaysRequest],
  void
>("Overlay.setShowScrollSnapOverlays", true)

export const setShowContainerQueryOverlays = /*#__PURE__*/ command<
  [params: Protocol.Overlay.SetShowContainerQueryOverlaysRequest],
  void
>("Overlay.setShowContainerQueryOverlays", true)

export const setShowInspectedElementAnchor = /*#__PURE__*/ command<
  [params: Protocol.Overlay.SetShowInspectedElementAnchorRequest],
  void
>("Overlay.setShowInspectedElementAnchor", true)

/** Requests that backend shows paint rectangles */
export const setShowPaintRects = /*#__PURE__*/ command<[params: Protocol.Overlay.SetShowPaintRectsRequest], void>(
  "Overlay.setShowPaintRects",
  true
)

/** Requests that backend shows layout shift regions */
export const setShowLayoutShiftRegions = /*#__PURE__*/ command<
  [params: Protocol.Overlay.SetShowLayoutShiftRegionsRequest],
  void
>("Overlay.setShowLayoutShiftRegions", true)

/** Requests that backend shows scroll bottleneck rects */
export const setShowScrollBottleneckRects = /*#__PURE__*/ command<
  [params: Protocol.Overlay.SetShowScrollBottleneckRectsRequest],
  void
>("Overlay.setShowScrollBottleneckRects", true)

/**
 * Deprecated, no longer has any effect.
 * @deprecated
 */
export const setShowHitTestBorders = /*#__PURE__*/ command<
  [params: Protocol.Overlay.SetShowHitTestBordersRequest],
  void
>("Overlay.setShowHitTestBorders", true)

/**
 * Deprecated, no longer has any effect.
 * @deprecated
 */
export const setShowWebVitals = /*#__PURE__*/ command<[params: Protocol.Overlay.SetShowWebVitalsRequest], void>(
  "Overlay.setShowWebVitals",
  true
)

/** Paints viewport size upon main frame resize. */
export const setShowViewportSizeOnResize = /*#__PURE__*/ command<
  [params: Protocol.Overlay.SetShowViewportSizeOnResizeRequest],
  void
>("Overlay.setShowViewportSizeOnResize", true)

/** Add a dual screen device hinge */
export const setShowHinge = /*#__PURE__*/ command<[params?: Protocol.Overlay.SetShowHingeRequest], void>(
  "Overlay.setShowHinge",
  true
)

/** Add a display cutout overlay. */
export const setShowDisplayCutout = /*#__PURE__*/ command<
  [params?: Protocol.Overlay.SetShowDisplayCutoutRequest],
  void
>("Overlay.setShowDisplayCutout", true)

/** Show elements in isolation mode with overlays. */
export const setShowIsolatedElements = /*#__PURE__*/ command<
  [params: Protocol.Overlay.SetShowIsolatedElementsRequest],
  void
>("Overlay.setShowIsolatedElements", true)

/** Show Window Controls Overlay for PWA */
export const setShowWindowControlsOverlay = /*#__PURE__*/ command<
  [params?: Protocol.Overlay.SetShowWindowControlsOverlayRequest],
  void
>("Overlay.setShowWindowControlsOverlay", true)

/**
 * Fired when the node should be inspected. This happens after call to `setInspectMode` or when
 * user manually inspects an element.
 */
export const inspectNodeRequested = /*#__PURE__*/ event<
  "Overlay.inspectNodeRequested",
  Protocol.Overlay.InspectNodeRequestedEvent
>("Overlay.inspectNodeRequested")

/** Fired when the node should be highlighted. This happens after call to `setInspectMode`. */
export const nodeHighlightRequested = /*#__PURE__*/ event<
  "Overlay.nodeHighlightRequested",
  Protocol.Overlay.NodeHighlightRequestedEvent
>("Overlay.nodeHighlightRequested")

/** Fired when user asks to capture screenshot of some area on the page. */
export const screenshotRequested = /*#__PURE__*/ event<
  "Overlay.screenshotRequested",
  Protocol.Overlay.ScreenshotRequestedEvent
>("Overlay.screenshotRequested")

/** Fired when user asks to show the Inspect panel. */
export const inspectPanelShowRequested = /*#__PURE__*/ event<
  "Overlay.inspectPanelShowRequested",
  Protocol.Overlay.InspectPanelShowRequestedEvent
>("Overlay.inspectPanelShowRequested")

/** Fired when user asks to restore the Inspected Element floating window. */
export const inspectedElementWindowRestored = /*#__PURE__*/ event<
  "Overlay.inspectedElementWindowRestored",
  Protocol.Overlay.InspectedElementWindowRestoredEvent
>("Overlay.inspectedElementWindowRestored")

/** Fired when user cancels the inspect mode. */
export const inspectModeCanceled = /*#__PURE__*/ event<"Overlay.inspectModeCanceled", void>(
  "Overlay.inspectModeCanceled"
)
