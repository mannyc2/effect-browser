/**
 * This domain provides experimental commands only supported in headless mode.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command, keptOn } from "../internal/definitions.ts"

/**
 * Sends a BeginFrame to the target and returns when the frame was completed. Optionally captures a
 * screenshot from the resulting frame. Requires that the target was created with enabled
 * BeginFrameControl. Designed for use with --run-all-compositor-stages-before-draw, see also
 * https://goo.gle/chrome-headless-rendering for more background.
 */
export const beginFrame = /*#__PURE__*/ command<
  [params?: Protocol.HeadlessExperimental.BeginFrameRequest],
  Protocol.HeadlessExperimental.BeginFrameResponse
>("HeadlessExperimental.beginFrame")

/**
 * Disables headless events for the target.
 * @deprecated
 */
export const disable = /*#__PURE__*/ command<[], void>("HeadlessExperimental.disable", true)

/**
 * Enables headless events for the target.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 * @deprecated
 */
export const enable = /*#__PURE__*/ keptOn<[], void>("HeadlessExperimental.enable", {
  method: "HeadlessExperimental.disable",
  params: {}
}, true)
