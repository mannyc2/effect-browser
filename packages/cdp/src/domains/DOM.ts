/**
 * This domain exposes DOM read/write operations. Each DOM Node is represented with its mirror object
 * that has an `id`. This `id` can be used to get additional information on the Node, resolve it into
 * the JavaScript object wrapper, etc. It is important that client receives DOM events only for the
 * nodes that are known to the client. Backend keeps track of the nodes that were sent to the client
 * and never sends the same node twice. It is client's responsibility to collect information about
 * the nodes that were sent to the client. Note that `iframe` owner elements will return
 * corresponding document elements as their child nodes.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 */
import type { Protocol } from "devtools-protocol"
import { command, event, keptOn } from "../internal/definitions.ts"

/**
 * Collects class names for the node with given id and all of it's child nodes.
 * @experimental
 */
export const collectClassNamesFromSubtree = /*#__PURE__*/ command<
  [params: Protocol.DOM.CollectClassNamesFromSubtreeRequest],
  Protocol.DOM.CollectClassNamesFromSubtreeResponse
>("DOM.collectClassNamesFromSubtree")

/**
 * Creates a deep copy of the specified node and places it into the target container before the
 * given anchor.
 * @experimental
 */
export const copyTo = /*#__PURE__*/ command<[params: Protocol.DOM.CopyToRequest], Protocol.DOM.CopyToResponse>(
  "DOM.copyTo"
)

/**
 * Describes node given its id, does not require domain to be enabled. Does not start tracking any
 * objects, can be used for automation.
 */
export const describeNode = /*#__PURE__*/ command<
  [params?: Protocol.DOM.DescribeNodeRequest],
  Protocol.DOM.DescribeNodeResponse
>("DOM.describeNode")

/**
 * Scrolls the specified rect of the given node into view if not already visible.
 * Note: exactly one between nodeId, backendNodeId and objectId should be passed
 * to identify the node.
 */
export const scrollIntoViewIfNeeded = /*#__PURE__*/ command<
  [params?: Protocol.DOM.ScrollIntoViewIfNeededRequest],
  void
>("DOM.scrollIntoViewIfNeeded", true)

/** Disables DOM agent for the given page. */
export const disable = /*#__PURE__*/ command<[], void>("DOM.disable", true)

/**
 * Discards search results from the session with the given id. `getSearchResults` should no longer
 * be called for that search.
 * @experimental
 */
export const discardSearchResults = /*#__PURE__*/ command<[params: Protocol.DOM.DiscardSearchResultsRequest], void>(
  "DOM.discardSearchResults",
  true
)

/**
 * Enables DOM agent for the given page.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const enable = /*#__PURE__*/ keptOn<[params?: Protocol.DOM.EnableRequest], void>("DOM.enable", {
  method: "DOM.disable",
  params: {}
}, true)

/** Focuses the given element. */
export const focus = /*#__PURE__*/ command<[params?: Protocol.DOM.FocusRequest], void>("DOM.focus", true)

/** Returns attributes for the specified node. */
export const getAttributes = /*#__PURE__*/ command<
  [params: Protocol.DOM.GetAttributesRequest],
  Protocol.DOM.GetAttributesResponse
>("DOM.getAttributes")

/** Returns boxes for the given node. */
export const getBoxModel = /*#__PURE__*/ command<
  [params?: Protocol.DOM.GetBoxModelRequest],
  Protocol.DOM.GetBoxModelResponse
>("DOM.getBoxModel")

/**
 * Returns quads that describe node position on the page. This method
 * might return multiple quads for inline nodes.
 * @experimental
 */
export const getContentQuads = /*#__PURE__*/ command<
  [params?: Protocol.DOM.GetContentQuadsRequest],
  Protocol.DOM.GetContentQuadsResponse
>("DOM.getContentQuads")

/**
 * Returns quads that describe the visible part of an element, along with the
 * visible fraction of the element. Visibility is computed as for an
 * IntersectionObserver with the implicit root, so it accounts for overflow
 * clips of ancestors, clip-path, iframes and the viewport, but not for other
 * elements covering the element. Works for elements only, not for other nodes.
 * @experimental
 */
export const getVisibleContentQuads = /*#__PURE__*/ command<
  [params?: Protocol.DOM.GetVisibleContentQuadsRequest],
  Protocol.DOM.GetVisibleContentQuadsResponse
>("DOM.getVisibleContentQuads")

/**
 * Returns the root DOM node (and optionally the subtree) to the caller.
 * Implicitly enables the DOM domain events for the current target.
 */
export const getDocument = /*#__PURE__*/ command<
  [params?: Protocol.DOM.GetDocumentRequest],
  Protocol.DOM.GetDocumentResponse
>("DOM.getDocument")

/**
 * Returns the root DOM node (and optionally the subtree) to the caller.
 * Deprecated, as it is not designed to work well with the rest of the DOM agent.
 * Use DOMSnapshot.captureSnapshot instead.
 * @deprecated
 */
export const getFlattenedDocument = /*#__PURE__*/ command<
  [params?: Protocol.DOM.GetFlattenedDocumentRequest],
  Protocol.DOM.GetFlattenedDocumentResponse
>("DOM.getFlattenedDocument")

/**
 * Finds nodes with a given computed style in a subtree.
 * @experimental
 */
export const getNodesForSubtreeByStyle = /*#__PURE__*/ command<
  [params: Protocol.DOM.GetNodesForSubtreeByStyleRequest],
  Protocol.DOM.GetNodesForSubtreeByStyleResponse
>("DOM.getNodesForSubtreeByStyle")

/**
 * Returns node id at given location. Depending on whether DOM domain is enabled, nodeId is
 * either returned or not.
 */
export const getNodeForLocation = /*#__PURE__*/ command<
  [params: Protocol.DOM.GetNodeForLocationRequest],
  Protocol.DOM.GetNodeForLocationResponse
>("DOM.getNodeForLocation")

/** Returns node's HTML markup. */
export const getOuterHTML = /*#__PURE__*/ command<
  [params?: Protocol.DOM.GetOuterHTMLRequest],
  Protocol.DOM.GetOuterHTMLResponse
>("DOM.getOuterHTML")

/**
 * Returns the id of the nearest ancestor that is a relayout boundary.
 * @experimental
 */
export const getRelayoutBoundary = /*#__PURE__*/ command<
  [params: Protocol.DOM.GetRelayoutBoundaryRequest],
  Protocol.DOM.GetRelayoutBoundaryResponse
>("DOM.getRelayoutBoundary")

/**
 * Returns search results from given `fromIndex` to given `toIndex` from the search with the given
 * identifier.
 * @experimental
 */
export const getSearchResults = /*#__PURE__*/ command<
  [params: Protocol.DOM.GetSearchResultsRequest],
  Protocol.DOM.GetSearchResultsResponse
>("DOM.getSearchResults")

/** Hides any highlight. */
export const hideHighlight = /*#__PURE__*/ command<[], void>("DOM.hideHighlight", true)

/** Highlights DOM node. */
export const highlightNode = /*#__PURE__*/ command<[], void>("DOM.highlightNode", true)

/** Highlights given rectangle. */
export const highlightRect = /*#__PURE__*/ command<[], void>("DOM.highlightRect", true)

/**
 * Marks last undoable state.
 * @experimental
 */
export const markUndoableState = /*#__PURE__*/ command<[], void>("DOM.markUndoableState", true)

/** Moves node into the new container, places it before the given anchor. */
export const moveTo = /*#__PURE__*/ command<[params: Protocol.DOM.MoveToRequest], Protocol.DOM.MoveToResponse>(
  "DOM.moveTo"
)

/**
 * Searches for a given string in the DOM tree. Use `getSearchResults` to access search results or
 * `cancelSearch` to end this search session.
 * @experimental
 */
export const performSearch = /*#__PURE__*/ command<
  [params: Protocol.DOM.PerformSearchRequest],
  Protocol.DOM.PerformSearchResponse
>("DOM.performSearch")

/**
 * Requests that the node is sent to the caller given its path. // FIXME, use XPath
 * @experimental
 */
export const pushNodeByPathToFrontend = /*#__PURE__*/ command<
  [params: Protocol.DOM.PushNodeByPathToFrontendRequest],
  Protocol.DOM.PushNodeByPathToFrontendResponse
>("DOM.pushNodeByPathToFrontend")

/**
 * Requests that a batch of nodes is sent to the caller given their backend node ids.
 * @experimental
 */
export const pushNodesByBackendIdsToFrontend = /*#__PURE__*/ command<
  [params: Protocol.DOM.PushNodesByBackendIdsToFrontendRequest],
  Protocol.DOM.PushNodesByBackendIdsToFrontendResponse
>("DOM.pushNodesByBackendIdsToFrontend")

/** Executes `querySelector` on a given node. */
export const querySelector = /*#__PURE__*/ command<
  [params: Protocol.DOM.QuerySelectorRequest],
  Protocol.DOM.QuerySelectorResponse
>("DOM.querySelector")

/** Executes `querySelectorAll` on a given node. */
export const querySelectorAll = /*#__PURE__*/ command<
  [params: Protocol.DOM.QuerySelectorAllRequest],
  Protocol.DOM.QuerySelectorAllResponse
>("DOM.querySelectorAll")

/**
 * Returns NodeIds of current top layer elements.
 * Top layer is rendered closest to the user within a viewport, therefore its elements always
 * appear on top of all other content.
 * @experimental
 */
export const getTopLayerElements = /*#__PURE__*/ command<[], Protocol.DOM.GetTopLayerElementsResponse>(
  "DOM.getTopLayerElements"
)

/**
 * Returns the NodeId of the matched element according to certain relations.
 * @experimental
 */
export const getElementByRelation = /*#__PURE__*/ command<
  [params: Protocol.DOM.GetElementByRelationRequest],
  Protocol.DOM.GetElementByRelationResponse
>("DOM.getElementByRelation")

/**
 * Re-does the last undone action.
 * @experimental
 */
export const redo = /*#__PURE__*/ command<[], void>("DOM.redo", true)

/** Removes attribute with given name from an element with given id. */
export const removeAttribute = /*#__PURE__*/ command<[params: Protocol.DOM.RemoveAttributeRequest], void>(
  "DOM.removeAttribute",
  true
)

/** Removes node with given id. */
export const removeNode = /*#__PURE__*/ command<[params: Protocol.DOM.RemoveNodeRequest], void>("DOM.removeNode", true)

/**
 * Requests that children of the node with given id are returned to the caller in form of
 * `setChildNodes` events where not only immediate children are retrieved, but all children down to
 * the specified depth.
 */
export const requestChildNodes = /*#__PURE__*/ command<[params: Protocol.DOM.RequestChildNodesRequest], void>(
  "DOM.requestChildNodes",
  true
)

/**
 * Requests that the node is sent to the caller given the JavaScript node object reference. All
 * nodes that form the path from the node to the root are also sent to the client as a series of
 * `setChildNodes` notifications.
 */
export const requestNode = /*#__PURE__*/ command<
  [params: Protocol.DOM.RequestNodeRequest],
  Protocol.DOM.RequestNodeResponse
>("DOM.requestNode")

/** Resolves the JavaScript node object for a given NodeId or BackendNodeId. */
export const resolveNode = /*#__PURE__*/ command<
  [params?: Protocol.DOM.ResolveNodeRequest],
  Protocol.DOM.ResolveNodeResponse
>("DOM.resolveNode")

/** Sets attribute for an element with given id. */
export const setAttributeValue = /*#__PURE__*/ command<[params: Protocol.DOM.SetAttributeValueRequest], void>(
  "DOM.setAttributeValue",
  true
)

/**
 * Sets attributes on element with given id. This method is useful when user edits some existing
 * attribute value and types in several attribute name/value pairs.
 */
export const setAttributesAsText = /*#__PURE__*/ command<[params: Protocol.DOM.SetAttributesAsTextRequest], void>(
  "DOM.setAttributesAsText",
  true
)

/** Sets files for the given file input element. */
export const setFileInputFiles = /*#__PURE__*/ command<[params: Protocol.DOM.SetFileInputFilesRequest], void>(
  "DOM.setFileInputFiles",
  true
)

/**
 * Sets if stack traces should be captured for Nodes. See `Node.getNodeStackTraces`. Default is disabled.
 * @experimental
 */
export const setNodeStackTracesEnabled = /*#__PURE__*/ command<
  [params: Protocol.DOM.SetNodeStackTracesEnabledRequest],
  void
>("DOM.setNodeStackTracesEnabled", true)

/**
 * Gets stack traces associated with a Node. As of now, only provides stack trace for Node creation.
 * @experimental
 */
export const getNodeStackTraces = /*#__PURE__*/ command<
  [params: Protocol.DOM.GetNodeStackTracesRequest],
  Protocol.DOM.GetNodeStackTracesResponse
>("DOM.getNodeStackTraces")

/**
 * Returns file information for the given
 * File wrapper.
 * @experimental
 */
export const getFileInfo = /*#__PURE__*/ command<
  [params: Protocol.DOM.GetFileInfoRequest],
  Protocol.DOM.GetFileInfoResponse
>("DOM.getFileInfo")

/**
 * Returns list of detached nodes
 * @experimental
 */
export const getDetachedDomNodes = /*#__PURE__*/ command<[], Protocol.DOM.GetDetachedDomNodesResponse>(
  "DOM.getDetachedDomNodes"
)

/**
 * Enables console to refer to the node with given id via $x (see Command Line API for more details
 * $x functions).
 * @experimental
 */
export const setInspectedNode = /*#__PURE__*/ command<[params: Protocol.DOM.SetInspectedNodeRequest], void>(
  "DOM.setInspectedNode",
  true
)

/** Sets node name for a node with given id. */
export const setNodeName = /*#__PURE__*/ command<
  [params: Protocol.DOM.SetNodeNameRequest],
  Protocol.DOM.SetNodeNameResponse
>("DOM.setNodeName")

/** Sets node value for a node with given id. */
export const setNodeValue = /*#__PURE__*/ command<[params: Protocol.DOM.SetNodeValueRequest], void>(
  "DOM.setNodeValue",
  true
)

/** Sets node HTML markup, returns new node id. */
export const setOuterHTML = /*#__PURE__*/ command<[params: Protocol.DOM.SetOuterHTMLRequest], void>(
  "DOM.setOuterHTML",
  true
)

/**
 * Undoes the last performed action.
 * @experimental
 */
export const undo = /*#__PURE__*/ command<[], void>("DOM.undo", true)

/**
 * Returns iframe node that owns iframe with the given domain.
 * @experimental
 */
export const getFrameOwner = /*#__PURE__*/ command<
  [params: Protocol.DOM.GetFrameOwnerRequest],
  Protocol.DOM.GetFrameOwnerResponse
>("DOM.getFrameOwner")

/**
 * Returns the query container of the given node based on container query
 * conditions: containerName, physical and logical axes, and whether it queries
 * scroll-state or anchored elements. If no axes are provided and
 * queriesScrollState is false, the style container is returned, which is the
 * direct parent or the closest element with a matching container-name.
 * @experimental
 */
export const getContainerForNode = /*#__PURE__*/ command<
  [params: Protocol.DOM.GetContainerForNodeRequest],
  Protocol.DOM.GetContainerForNodeResponse
>("DOM.getContainerForNode")

/**
 * Returns the descendants of a container query container that have
 * container queries against this container.
 * @experimental
 */
export const getQueryingDescendantsForContainer = /*#__PURE__*/ command<
  [params: Protocol.DOM.GetQueryingDescendantsForContainerRequest],
  Protocol.DOM.GetQueryingDescendantsForContainerResponse
>("DOM.getQueryingDescendantsForContainer")

/**
 * Returns the target anchor element of the given anchor query according to
 * https://www.w3.org/TR/css-anchor-position-1/#target.
 * @experimental
 */
export const getAnchorElement = /*#__PURE__*/ command<
  [params: Protocol.DOM.GetAnchorElementRequest],
  Protocol.DOM.GetAnchorElementResponse
>("DOM.getAnchorElement")

/**
 * When enabling, this API force-opens the popover identified by nodeId
 * and keeps it open until disabled.
 * @experimental
 */
export const forceShowPopover = /*#__PURE__*/ command<
  [params: Protocol.DOM.ForceShowPopoverRequest],
  Protocol.DOM.ForceShowPopoverResponse
>("DOM.forceShowPopover")

/**
 * Returns candidate nodes that are configured as triggers for the given popover.
 * @experimental
 */
export const getImplicitAnchorCandidates = /*#__PURE__*/ command<
  [params: Protocol.DOM.GetImplicitAnchorCandidatesRequest],
  Protocol.DOM.GetImplicitAnchorCandidatesResponse
>("DOM.getImplicitAnchorCandidates")

/**
 * When enabling, this API forces an element to gain interest in its target,
 * keeping interest active until disabled.
 * @experimental
 */
export const forceShowInterest = /*#__PURE__*/ command<[params: Protocol.DOM.ForceShowInterestRequest], void>(
  "DOM.forceShowInterest",
  true
)

/**
 * Sets a spelling or grammar error marker on the given range of text.
 * See https://github.com/Igalia/explainers/blob/main/force-spelling-grammar-markers/README.md
 * Note: exactly one between nodeId, backendNodeId and objectId should be passed
 * to identify the node.
 * @experimental
 */
export const setTextMarker = /*#__PURE__*/ command<[params: Protocol.DOM.SetTextMarkerRequest], void>(
  "DOM.setTextMarker",
  true
)

/**
 * Clears the spelling and grammar error text markers overlapping the ranges
 * set by setTextMarker in this session. These markers are also removed when
 * the DOM domain is disabled or the session ends.
 * @experimental
 */
export const clearTextMarkers = /*#__PURE__*/ command<[], void>("DOM.clearTextMarkers", true)

/** Fired when `Element`'s attribute is modified. */
export const attributeModified = /*#__PURE__*/ event<"DOM.attributeModified", Protocol.DOM.AttributeModifiedEvent>(
  "DOM.attributeModified"
)

/**
 * Fired when `Element`'s adoptedStyleSheets are modified.
 * @experimental
 */
export const adoptedStyleSheetsModified = /*#__PURE__*/ event<
  "DOM.adoptedStyleSheetsModified",
  Protocol.DOM.AdoptedStyleSheetsModifiedEvent
>("DOM.adoptedStyleSheetsModified")

/** Fired when `Element`'s attribute is removed. */
export const attributeRemoved = /*#__PURE__*/ event<"DOM.attributeRemoved", Protocol.DOM.AttributeRemovedEvent>(
  "DOM.attributeRemoved"
)

/** Mirrors `DOMCharacterDataModified` event. */
export const characterDataModified = /*#__PURE__*/ event<
  "DOM.characterDataModified",
  Protocol.DOM.CharacterDataModifiedEvent
>("DOM.characterDataModified")

/** Fired when `Container`'s child node count has changed. */
export const childNodeCountUpdated = /*#__PURE__*/ event<
  "DOM.childNodeCountUpdated",
  Protocol.DOM.ChildNodeCountUpdatedEvent
>("DOM.childNodeCountUpdated")

/** Mirrors `DOMNodeInserted` event. */
export const childNodeInserted = /*#__PURE__*/ event<"DOM.childNodeInserted", Protocol.DOM.ChildNodeInsertedEvent>(
  "DOM.childNodeInserted"
)

/** Mirrors `DOMNodeRemoved` event. */
export const childNodeRemoved = /*#__PURE__*/ event<"DOM.childNodeRemoved", Protocol.DOM.ChildNodeRemovedEvent>(
  "DOM.childNodeRemoved"
)

/**
 * Called when distribution is changed.
 * @experimental
 */
export const distributedNodesUpdated = /*#__PURE__*/ event<
  "DOM.distributedNodesUpdated",
  Protocol.DOM.DistributedNodesUpdatedEvent
>("DOM.distributedNodesUpdated")

/** Fired when `Document` has been totally updated. Node ids are no longer valid. */
export const documentUpdated = /*#__PURE__*/ event<"DOM.documentUpdated", void>("DOM.documentUpdated")

/**
 * Fired when `Element`'s inline style is modified via a CSS property modification.
 * @experimental
 */
export const inlineStyleInvalidated = /*#__PURE__*/ event<
  "DOM.inlineStyleInvalidated",
  Protocol.DOM.InlineStyleInvalidatedEvent
>("DOM.inlineStyleInvalidated")

/**
 * Called when a pseudo element is added to an element.
 * @experimental
 */
export const pseudoElementAdded = /*#__PURE__*/ event<"DOM.pseudoElementAdded", Protocol.DOM.PseudoElementAddedEvent>(
  "DOM.pseudoElementAdded"
)

/**
 * Called when top layer elements are changed.
 * @experimental
 */
export const topLayerElementsUpdated = /*#__PURE__*/ event<"DOM.topLayerElementsUpdated", void>(
  "DOM.topLayerElementsUpdated"
)

/**
 * Fired when a node's scrollability state changes.
 * @experimental
 */
export const scrollableFlagUpdated = /*#__PURE__*/ event<
  "DOM.scrollableFlagUpdated",
  Protocol.DOM.ScrollableFlagUpdatedEvent
>("DOM.scrollableFlagUpdated")

/**
 * Fired when a node's ad related state changes.
 * @experimental
 */
export const adRelatedStateUpdated = /*#__PURE__*/ event<
  "DOM.adRelatedStateUpdated",
  Protocol.DOM.AdRelatedStateUpdatedEvent
>("DOM.adRelatedStateUpdated")

/**
 * Fired when a node's starting styles changes.
 * @experimental
 */
export const affectedByStartingStylesFlagUpdated = /*#__PURE__*/ event<
  "DOM.affectedByStartingStylesFlagUpdated",
  Protocol.DOM.AffectedByStartingStylesFlagUpdatedEvent
>("DOM.affectedByStartingStylesFlagUpdated")

/**
 * Called when a pseudo element is removed from an element.
 * @experimental
 */
export const pseudoElementRemoved = /*#__PURE__*/ event<
  "DOM.pseudoElementRemoved",
  Protocol.DOM.PseudoElementRemovedEvent
>("DOM.pseudoElementRemoved")

/**
 * Fired when backend wants to provide client with the missing DOM structure. This happens upon
 * most of the calls requesting node ids.
 */
export const setChildNodes = /*#__PURE__*/ event<"DOM.setChildNodes", Protocol.DOM.SetChildNodesEvent>(
  "DOM.setChildNodes"
)

/**
 * Called when shadow root is popped from the element.
 * @experimental
 */
export const shadowRootPopped = /*#__PURE__*/ event<"DOM.shadowRootPopped", Protocol.DOM.ShadowRootPoppedEvent>(
  "DOM.shadowRootPopped"
)

/**
 * Called when shadow root is pushed into the element.
 * @experimental
 */
export const shadowRootPushed = /*#__PURE__*/ event<"DOM.shadowRootPushed", Protocol.DOM.ShadowRootPushedEvent>(
  "DOM.shadowRootPushed"
)
