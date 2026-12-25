/**
 * A domain for interacting with Cast, Presentation API, and Remote Playback API
 * functionalities.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command, event, keptOn } from "../internal/definitions.ts"

/**
 * Starts observing for sinks that can be used for tab mirroring, and if set,
 * sinks compatible with |presentationUrl| as well. When sinks are found, a
 * |sinksUpdated| event is fired.
 * Also starts observing for issue messages. When an issue is added or removed,
 * an |issueUpdated| event is fired.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const enable = /*#__PURE__*/ keptOn<[params?: Protocol.Cast.EnableRequest], void>("Cast.enable", {
  method: "Cast.disable",
  params: {}
}, true)

/** Stops observing for sinks and issues. */
export const disable = /*#__PURE__*/ command<[], void>("Cast.disable", true)

/**
 * Sets a sink to be used when the web page requests the browser to choose a
 * sink via Presentation API, Remote Playback API, or Cast SDK.
 */
export const setSinkToUse = /*#__PURE__*/ command<[params: Protocol.Cast.SetSinkToUseRequest], void>(
  "Cast.setSinkToUse",
  true
)

/** Starts mirroring the desktop to the sink. */
export const startDesktopMirroring = /*#__PURE__*/ command<[params: Protocol.Cast.StartDesktopMirroringRequest], void>(
  "Cast.startDesktopMirroring",
  true
)

/** Starts mirroring the tab to the sink. */
export const startTabMirroring = /*#__PURE__*/ command<[params: Protocol.Cast.StartTabMirroringRequest], void>(
  "Cast.startTabMirroring",
  true
)

/** Stops the active Cast session on the sink. */
export const stopCasting = /*#__PURE__*/ command<[params: Protocol.Cast.StopCastingRequest], void>(
  "Cast.stopCasting",
  true
)

/**
 * This is fired whenever the list of available sinks changes. A sink is a
 * device or a software surface that you can cast to.
 */
export const sinksUpdated = /*#__PURE__*/ event<"Cast.sinksUpdated", Protocol.Cast.SinksUpdatedEvent>(
  "Cast.sinksUpdated"
)

/**
 * This is fired whenever the outstanding issue/error message changes.
 * |issueMessage| is empty if there is no issue.
 */
export const issueUpdated = /*#__PURE__*/ event<"Cast.issueUpdated", Protocol.Cast.IssueUpdatedEvent>(
  "Cast.issueUpdated"
)
