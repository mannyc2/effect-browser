/**
 * This domain exposes CSS read/write operations. All CSS objects (stylesheets, rules, and styles)
 * have an associated `id` used in subsequent operations on the related object. Each object type has
 * a specific `id` structure, and those are not interchangeable between objects of different kinds.
 * CSS objects can be loaded using the `get*ForNode()` calls (which accept a DOM node id). A client
 * can also keep track of stylesheets via the `styleSheetAdded`/`styleSheetRemoved` events and
 * subsequently load the required stylesheet contents using the `getStyleSheet[Text]()` methods.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command, event, keptOn } from "../internal/definitions.ts"

/**
 * Inserts a new rule with the given `ruleText` in a stylesheet with given `styleSheetId`, at the
 * position specified by `location`.
 */
export const addRule = /*#__PURE__*/ command<[params: Protocol.CSS.AddRuleRequest], Protocol.CSS.AddRuleResponse>(
  "CSS.addRule"
)

/** Returns all class names from specified stylesheet. */
export const collectClassNames = /*#__PURE__*/ command<
  [params: Protocol.CSS.CollectClassNamesRequest],
  Protocol.CSS.CollectClassNamesResponse
>("CSS.collectClassNames")

/** Creates a new special "via-inspector" stylesheet in the frame with given `frameId`. */
export const createStyleSheet = /*#__PURE__*/ command<
  [params: Protocol.CSS.CreateStyleSheetRequest],
  Protocol.CSS.CreateStyleSheetResponse
>("CSS.createStyleSheet")

/** Disables the CSS agent for the given page. */
export const disable = /*#__PURE__*/ command<[], void>("CSS.disable", true)

/**
 * Enables the CSS agent for the given page. Clients should not assume that the CSS agent has been
 * enabled until the result of this command is received.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const enable = /*#__PURE__*/ keptOn<[], void>("CSS.enable", { method: "CSS.disable", params: {} }, true)

/**
 * Ensures that the given node will have specified pseudo-classes whenever its style is computed by
 * the browser.
 */
export const forcePseudoState = /*#__PURE__*/ command<[params: Protocol.CSS.ForcePseudoStateRequest], void>(
  "CSS.forcePseudoState",
  true
)

/** Ensures that the given node is in its starting-style state. */
export const forceStartingStyle = /*#__PURE__*/ command<[params: Protocol.CSS.ForceStartingStyleRequest], void>(
  "CSS.forceStartingStyle",
  true
)

/** Forces a position-try option for the given node. */
export const forcePositionTryOption = /*#__PURE__*/ command<[params: Protocol.CSS.ForcePositionTryOptionRequest], void>(
  "CSS.forcePositionTryOption",
  true
)

export const getBackgroundColors = /*#__PURE__*/ command<
  [params: Protocol.CSS.GetBackgroundColorsRequest],
  Protocol.CSS.GetBackgroundColorsResponse
>("CSS.getBackgroundColors")

/** Returns the computed style for a DOM node identified by `nodeId`. */
export const getComputedStyleForNode = /*#__PURE__*/ command<
  [params: Protocol.CSS.GetComputedStyleForNodeRequest],
  Protocol.CSS.GetComputedStyleForNodeResponse
>("CSS.getComputedStyleForNode")

/**
 * Resolve the specified values in the context of the provided element.
 * For example, a value of '1em' is evaluated according to the computed
 * 'font-size' of the element and a value 'calc(1px + 2px)' will be
 * resolved to '3px'.
 * If the `propertyName` was specified the `values` are resolved as if
 * they were property's declaration. If a value cannot be parsed according
 * to the provided property syntax, the value is parsed using combined
 * syntax as if null `propertyName` was provided. If the value cannot be
 * resolved even then, return the provided value without any changes.
 * Note: this function currently does not resolve CSS random() function,
 * it returns unmodified random() function parts.`
 * @experimental
 */
export const resolveValues = /*#__PURE__*/ command<
  [params: Protocol.CSS.ResolveValuesRequest],
  Protocol.CSS.ResolveValuesResponse
>("CSS.resolveValues")

/** @experimental */
export const getLonghandProperties = /*#__PURE__*/ command<
  [params: Protocol.CSS.GetLonghandPropertiesRequest],
  Protocol.CSS.GetLonghandPropertiesResponse
>("CSS.getLonghandProperties")

/**
 * Returns the styles defined inline (explicitly in the "style" attribute and implicitly, using DOM
 * attributes) for a DOM node identified by `nodeId`.
 */
export const getInlineStylesForNode = /*#__PURE__*/ command<
  [params: Protocol.CSS.GetInlineStylesForNodeRequest],
  Protocol.CSS.GetInlineStylesForNodeResponse
>("CSS.getInlineStylesForNode")

/**
 * Returns the styles coming from animations & transitions
 * including the animation & transition styles coming from inheritance chain.
 * @experimental
 */
export const getAnimatedStylesForNode = /*#__PURE__*/ command<
  [params: Protocol.CSS.GetAnimatedStylesForNodeRequest],
  Protocol.CSS.GetAnimatedStylesForNodeResponse
>("CSS.getAnimatedStylesForNode")

/** Returns requested styles for a DOM node identified by `nodeId`. */
export const getMatchedStylesForNode = /*#__PURE__*/ command<
  [params: Protocol.CSS.GetMatchedStylesForNodeRequest],
  Protocol.CSS.GetMatchedStylesForNodeResponse
>("CSS.getMatchedStylesForNode")

/**
 * Returns the values of the default UA-defined environment variables used in env()
 * @experimental
 */
export const getEnvironmentVariables = /*#__PURE__*/ command<[], Protocol.CSS.GetEnvironmentVariablesResponse>(
  "CSS.getEnvironmentVariables"
)

/** Returns all media queries parsed by the rendering engine. */
export const getMediaQueries = /*#__PURE__*/ command<[], Protocol.CSS.GetMediaQueriesResponse>("CSS.getMediaQueries")

/**
 * Requests information about platform fonts which we used to render child TextNodes in the given
 * node.
 */
export const getPlatformFontsForNode = /*#__PURE__*/ command<
  [params: Protocol.CSS.GetPlatformFontsForNodeRequest],
  Protocol.CSS.GetPlatformFontsForNodeResponse
>("CSS.getPlatformFontsForNode")

/** Returns the current textual content for a stylesheet. */
export const getStyleSheetText = /*#__PURE__*/ command<
  [params: Protocol.CSS.GetStyleSheetTextRequest],
  Protocol.CSS.GetStyleSheetTextResponse
>("CSS.getStyleSheetText")

/**
 * Returns all layers parsed by the rendering engine for the tree scope of a node.
 * Given a DOM element identified by nodeId, getLayersForNode returns the root
 * layer for the nearest ancestor document or shadow root. The layer root contains
 * the full layer tree for the tree scope and their ordering.
 * @experimental
 */
export const getLayersForNode = /*#__PURE__*/ command<
  [params: Protocol.CSS.GetLayersForNodeRequest],
  Protocol.CSS.GetLayersForNodeResponse
>("CSS.getLayersForNode")

/**
 * Given a CSS selector text and a style sheet ID, getLocationForSelector
 * returns an array of locations of the CSS selector in the style sheet.
 * @experimental
 */
export const getLocationForSelector = /*#__PURE__*/ command<
  [params: Protocol.CSS.GetLocationForSelectorRequest],
  Protocol.CSS.GetLocationForSelectorResponse
>("CSS.getLocationForSelector")

/**
 * Starts tracking the given node for the computed style updates
 * and whenever the computed style is updated for node, it queues
 * a `computedStyleUpdated` event with throttling.
 * There can only be 1 node tracked for computed style updates
 * so passing a new node id removes tracking from the previous node.
 * Pass `undefined` to disable tracking.
 * @experimental
 */
export const trackComputedStyleUpdatesForNode = /*#__PURE__*/ command<
  [params?: Protocol.CSS.TrackComputedStyleUpdatesForNodeRequest],
  void
>("CSS.trackComputedStyleUpdatesForNode", true)

/**
 * Starts tracking the given computed styles for updates. The specified array of properties
 * replaces the one previously specified. Pass empty array to disable tracking.
 * Use takeComputedStyleUpdates to retrieve the list of nodes that had properties modified.
 * The changes to computed style properties are only tracked for nodes pushed to the front-end
 * by the DOM agent. If no changes to the tracked properties occur after the node has been pushed
 * to the front-end, no updates will be issued for the node.
 * @experimental
 */
export const trackComputedStyleUpdates = /*#__PURE__*/ command<
  [params: Protocol.CSS.TrackComputedStyleUpdatesRequest],
  void
>("CSS.trackComputedStyleUpdates", true)

/**
 * Polls the next batch of computed style updates.
 * @experimental
 */
export const takeComputedStyleUpdates = /*#__PURE__*/ command<[], Protocol.CSS.TakeComputedStyleUpdatesResponse>(
  "CSS.takeComputedStyleUpdates"
)

/**
 * Find a rule with the given active property for the given node and set the new value for this
 * property
 */
export const setEffectivePropertyValueForNode = /*#__PURE__*/ command<
  [params: Protocol.CSS.SetEffectivePropertyValueForNodeRequest],
  void
>("CSS.setEffectivePropertyValueForNode", true)

/** Modifies the property rule property name. */
export const setPropertyRulePropertyName = /*#__PURE__*/ command<
  [params: Protocol.CSS.SetPropertyRulePropertyNameRequest],
  Protocol.CSS.SetPropertyRulePropertyNameResponse
>("CSS.setPropertyRulePropertyName")

/** Modifies the keyframe rule key text. */
export const setKeyframeKey = /*#__PURE__*/ command<
  [params: Protocol.CSS.SetKeyframeKeyRequest],
  Protocol.CSS.SetKeyframeKeyResponse
>("CSS.setKeyframeKey")

/** Modifies the rule selector. */
export const setMediaText = /*#__PURE__*/ command<
  [params: Protocol.CSS.SetMediaTextRequest],
  Protocol.CSS.SetMediaTextResponse
>("CSS.setMediaText")

/**
 * Modifies the expression of a container query.
 * Deprecated. Use setContainerQueryConditionText instead.
 * @deprecated
 * @experimental
 */
export const setContainerQueryText = /*#__PURE__*/ command<
  [params: Protocol.CSS.SetContainerQueryTextRequest],
  Protocol.CSS.SetContainerQueryTextResponse
>("CSS.setContainerQueryText")

/** @experimental */
export const setContainerQueryConditionText = /*#__PURE__*/ command<
  [params: Protocol.CSS.SetContainerQueryConditionTextRequest],
  Protocol.CSS.SetContainerQueryConditionTextResponse
>("CSS.setContainerQueryConditionText")

/**
 * Modifies the expression of a supports at-rule.
 * @experimental
 */
export const setSupportsText = /*#__PURE__*/ command<
  [params: Protocol.CSS.SetSupportsTextRequest],
  Protocol.CSS.SetSupportsTextResponse
>("CSS.setSupportsText")

/**
 * Modifies the expression of a navigation at-rule.
 * @experimental
 */
export const setNavigationText = /*#__PURE__*/ command<
  [params: Protocol.CSS.SetNavigationTextRequest],
  Protocol.CSS.SetNavigationTextResponse
>("CSS.setNavigationText")

/**
 * Modifies the expression of a scope at-rule.
 * @experimental
 */
export const setScopeText = /*#__PURE__*/ command<
  [params: Protocol.CSS.SetScopeTextRequest],
  Protocol.CSS.SetScopeTextResponse
>("CSS.setScopeText")

/** Modifies the rule selector. */
export const setRuleSelector = /*#__PURE__*/ command<
  [params: Protocol.CSS.SetRuleSelectorRequest],
  Protocol.CSS.SetRuleSelectorResponse
>("CSS.setRuleSelector")

/** Sets the new stylesheet text. */
export const setStyleSheetText = /*#__PURE__*/ command<
  [params: Protocol.CSS.SetStyleSheetTextRequest],
  Protocol.CSS.SetStyleSheetTextResponse
>("CSS.setStyleSheetText")

/** Applies specified style edits one after another in the given order. */
export const setStyleTexts = /*#__PURE__*/ command<
  [params: Protocol.CSS.SetStyleTextsRequest],
  Protocol.CSS.SetStyleTextsResponse
>("CSS.setStyleTexts")

/**
 * Enables the selector recording.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const startRuleUsageTracking = /*#__PURE__*/ keptOn<[], void>("CSS.startRuleUsageTracking", {
  method: "CSS.stopRuleUsageTracking",
  params: {}
}, true)

/**
 * Stop tracking rule usage and return the list of rules that were used since last call to
 * `takeCoverageDelta` (or since start of coverage instrumentation).
 */
export const stopRuleUsageTracking = /*#__PURE__*/ command<[], Protocol.CSS.StopRuleUsageTrackingResponse>(
  "CSS.stopRuleUsageTracking"
)

/**
 * Obtain list of rules that became used since last call to this method (or since start of coverage
 * instrumentation).
 */
export const takeCoverageDelta = /*#__PURE__*/ command<[], Protocol.CSS.TakeCoverageDeltaResponse>(
  "CSS.takeCoverageDelta"
)

/**
 * Enables/disables rendering of local CSS fonts (enabled by default).
 * @experimental
 */
export const setLocalFontsEnabled = /*#__PURE__*/ command<[params: Protocol.CSS.SetLocalFontsEnabledRequest], void>(
  "CSS.setLocalFontsEnabled",
  true
)

/**
 * Fires whenever a web font is updated.  A non-empty font parameter indicates a successfully loaded
 * web font.
 */
export const fontsUpdated = /*#__PURE__*/ event<"CSS.fontsUpdated", Protocol.CSS.FontsUpdatedEvent>("CSS.fontsUpdated")

/**
 * Fires whenever a MediaQuery result changes (for example, after a browser window has been
 * resized.) The current implementation considers only viewport-dependent media features.
 */
export const mediaQueryResultChanged = /*#__PURE__*/ event<"CSS.mediaQueryResultChanged", void>(
  "CSS.mediaQueryResultChanged"
)

/** Fired whenever an active document stylesheet is added. */
export const styleSheetAdded = /*#__PURE__*/ event<"CSS.styleSheetAdded", Protocol.CSS.StyleSheetAddedEvent>(
  "CSS.styleSheetAdded"
)

/** Fired whenever a stylesheet is changed as a result of the client operation. */
export const styleSheetChanged = /*#__PURE__*/ event<"CSS.styleSheetChanged", Protocol.CSS.StyleSheetChangedEvent>(
  "CSS.styleSheetChanged"
)

/** Fired whenever an active document stylesheet is removed. */
export const styleSheetRemoved = /*#__PURE__*/ event<"CSS.styleSheetRemoved", Protocol.CSS.StyleSheetRemovedEvent>(
  "CSS.styleSheetRemoved"
)

/** @experimental */
export const computedStyleUpdated = /*#__PURE__*/ event<
  "CSS.computedStyleUpdated",
  Protocol.CSS.ComputedStyleUpdatedEvent
>("CSS.computedStyleUpdated")
