/**
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command, keptOn, question } from "../internal/definitions.ts"

/**
 * Enable events in this domain.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const enable = /*#__PURE__*/ keptOn<[], void>("DeviceAccess.enable", {
  method: "DeviceAccess.disable",
  params: {}
}, true)

/** Disable events in this domain. */
export const disable = /*#__PURE__*/ command<[], void>("DeviceAccess.disable", true)

/** Select a device in response to a DeviceAccess.deviceRequestPrompted event. */
export const selectPrompt = /*#__PURE__*/ command<[params: Protocol.DeviceAccess.SelectPromptRequest], void>(
  "DeviceAccess.selectPrompt",
  true
)

/** Cancel a prompt in response to a DeviceAccess.deviceRequestPrompted event. */
export const cancelPrompt = /*#__PURE__*/ command<[params: Protocol.DeviceAccess.CancelPromptRequest], void>(
  "DeviceAccess.cancelPrompt",
  true
)

/**
 * A device request opened a user prompt to select a device. Respond with the
 * selectPrompt or cancelPrompt command.
 *
 * Chrome waits for an answer: `Cdp.answer(DeviceAccess.deviceRequestPrompted, …)`.
 */
export const deviceRequestPrompted = /*#__PURE__*/ question<
  "DeviceAccess.deviceRequestPrompted",
  Protocol.DeviceAccess.DeviceRequestPromptedEvent
>("DeviceAccess.deviceRequestPrompted")
