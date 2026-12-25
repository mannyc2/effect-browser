/**
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command, event, keptOn } from "../internal/definitions.ts"

/** Disables the accessibility domain. */
export const disable = /*#__PURE__*/ command<[], void>("Accessibility.disable", true)

/**
 * Enables the accessibility domain which causes `AXNodeId`s to remain consistent between method calls.
 * This turns on accessibility for the page, which can impact performance until accessibility is disabled.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const enable = /*#__PURE__*/ keptOn<[], void>("Accessibility.enable", {
  method: "Accessibility.disable",
  params: {}
}, true)

/**
 * Fetches the accessibility node and partial accessibility tree for either the AXNode or
 * DOM node, if it exists.
 * @experimental
 */
export const getPartialAXTree = /*#__PURE__*/ command<
  [params?: Protocol.Accessibility.GetPartialAXTreeRequest],
  Protocol.Accessibility.GetPartialAXTreeResponse
>("Accessibility.getPartialAXTree")

/**
 * Fetches the entire accessibility tree for the root Document
 * @experimental
 */
export const getFullAXTree = /*#__PURE__*/ command<
  [params?: Protocol.Accessibility.GetFullAXTreeRequest],
  Protocol.Accessibility.GetFullAXTreeResponse
>("Accessibility.getFullAXTree")

/**
 * Fetches the root node.
 * Requires `enable()` to have been called previously.
 * @experimental
 */
export const getRootAXNode = /*#__PURE__*/ command<
  [params?: Protocol.Accessibility.GetRootAXNodeRequest],
  Protocol.Accessibility.GetRootAXNodeResponse
>("Accessibility.getRootAXNode")

/**
 * Fetches a node and all ancestors up to and including the root.
 * Requires `enable()` to have been called previously.
 * @experimental
 */
export const getAXNodeAndAncestors = /*#__PURE__*/ command<
  [params?: Protocol.Accessibility.GetAXNodeAndAncestorsRequest],
  Protocol.Accessibility.GetAXNodeAndAncestorsResponse
>("Accessibility.getAXNodeAndAncestors")

/**
 * Fetches a particular accessibility node by AXNodeId.
 * Requires `enable()` to have been called previously.
 * @experimental
 */
export const getChildAXNodes = /*#__PURE__*/ command<
  [params: Protocol.Accessibility.GetChildAXNodesRequest],
  Protocol.Accessibility.GetChildAXNodesResponse
>("Accessibility.getChildAXNodes")

/**
 * Query a DOM node's accessibility subtree for accessible name and role.
 * This command computes the name and role for all nodes in the subtree, including those that are
 * ignored for accessibility, and returns those that match the specified name and role. If no DOM
 * node is specified, or the DOM node does not exist, the command returns an error. If neither
 * `accessibleName` or `role` is specified, it returns all the accessibility nodes in the subtree.
 * @experimental
 */
export const queryAXTree = /*#__PURE__*/ command<
  [params?: Protocol.Accessibility.QueryAXTreeRequest],
  Protocol.Accessibility.QueryAXTreeResponse
>("Accessibility.queryAXTree")

/**
 * The loadComplete event mirrors the load complete event sent by the browser to assistive
 * technology when the web page has finished loading.
 * @experimental
 */
export const loadComplete = /*#__PURE__*/ event<"Accessibility.loadComplete", Protocol.Accessibility.LoadCompleteEvent>(
  "Accessibility.loadComplete"
)

/**
 * The nodesUpdated event is sent every time a previously requested node has changed the in tree.
 * @experimental
 */
export const nodesUpdated = /*#__PURE__*/ event<"Accessibility.nodesUpdated", Protocol.Accessibility.NodesUpdatedEvent>(
  "Accessibility.nodesUpdated"
)
