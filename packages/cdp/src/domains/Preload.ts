/**
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command, event, keptOn } from "../internal/definitions.ts"

/** It stays on until the scope closes, or longer if another part of the program has it on too. */
export const enable = /*#__PURE__*/ keptOn<[], void>("Preload.enable", { method: "Preload.disable", params: {} }, true)

export const disable = /*#__PURE__*/ command<[], void>("Preload.disable", true)

/** Upsert. Currently, it is only emitted when a rule set added. */
export const ruleSetUpdated = /*#__PURE__*/ event<"Preload.ruleSetUpdated", Protocol.Preload.RuleSetUpdatedEvent>(
  "Preload.ruleSetUpdated"
)

export const ruleSetRemoved = /*#__PURE__*/ event<"Preload.ruleSetRemoved", Protocol.Preload.RuleSetRemovedEvent>(
  "Preload.ruleSetRemoved"
)

/** Fired when a preload enabled state is updated. */
export const preloadEnabledStateUpdated = /*#__PURE__*/ event<
  "Preload.preloadEnabledStateUpdated",
  Protocol.Preload.PreloadEnabledStateUpdatedEvent
>("Preload.preloadEnabledStateUpdated")

/** Fired when a prefetch attempt is updated. */
export const prefetchStatusUpdated = /*#__PURE__*/ event<
  "Preload.prefetchStatusUpdated",
  Protocol.Preload.PrefetchStatusUpdatedEvent
>("Preload.prefetchStatusUpdated")

/** Fired when a prerender attempt is updated. */
export const prerenderStatusUpdated = /*#__PURE__*/ event<
  "Preload.prerenderStatusUpdated",
  Protocol.Preload.PrerenderStatusUpdatedEvent
>("Preload.prerenderStatusUpdated")

/** Send a list of sources for all preloading attempts in a document. */
export const preloadingAttemptSourcesUpdated = /*#__PURE__*/ event<
  "Preload.preloadingAttemptSourcesUpdated",
  Protocol.Preload.PreloadingAttemptSourcesUpdatedEvent
>("Preload.preloadingAttemptSourcesUpdated")
