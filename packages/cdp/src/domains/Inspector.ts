/**
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command, event, keptOn } from "../internal/definitions.ts"

/** Disables inspector domain notifications. */
export const disable = /*#__PURE__*/ command<[], void>("Inspector.disable", true)

/**
 * Enables inspector domain notifications.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const enable = /*#__PURE__*/ keptOn<[], void>(
  "Inspector.enable",
  { method: "Inspector.disable", params: {} },
  true
)

/** Fired when remote debugging connection is about to be terminated. Contains detach reason. */
export const detached = /*#__PURE__*/ event<"Inspector.detached", Protocol.Inspector.DetachedEvent>(
  "Inspector.detached"
)

/** Fired when debugging target has crashed */
export const targetCrashed = /*#__PURE__*/ event<"Inspector.targetCrashed", void>("Inspector.targetCrashed")

/** Fired when debugging target has reloaded after crash */
export const targetReloadedAfterCrash = /*#__PURE__*/ event<"Inspector.targetReloadedAfterCrash", void>(
  "Inspector.targetReloadedAfterCrash"
)

/**
 * Fired on worker targets when main worker script and any imported scripts have been evaluated.
 * @experimental
 */
export const workerScriptLoaded = /*#__PURE__*/ event<"Inspector.workerScriptLoaded", void>(
  "Inspector.workerScriptLoaded"
)
