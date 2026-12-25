/**
 * This domain allows interacting with the FedCM dialog.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command, event, keptOn, question } from "../internal/definitions.ts"

/** It stays on until the scope closes, or longer if another part of the program has it on too. */
export const enable = /*#__PURE__*/ keptOn<[params?: Protocol.FedCm.EnableRequest], void>("FedCm.enable", {
  method: "FedCm.disable",
  params: {}
}, true)

export const disable = /*#__PURE__*/ command<[], void>("FedCm.disable", true)

export const selectAccount = /*#__PURE__*/ command<[params: Protocol.FedCm.SelectAccountRequest], void>(
  "FedCm.selectAccount",
  true
)

export const clickDialogButton = /*#__PURE__*/ command<[params: Protocol.FedCm.ClickDialogButtonRequest], void>(
  "FedCm.clickDialogButton",
  true
)

export const openUrl = /*#__PURE__*/ command<[params: Protocol.FedCm.OpenUrlRequest], void>("FedCm.openUrl", true)

export const dismissDialog = /*#__PURE__*/ command<[params: Protocol.FedCm.DismissDialogRequest], void>(
  "FedCm.dismissDialog",
  true
)

/**
 * Resets the cooldown time, if any, to allow the next FedCM call to show
 * a dialog even if one was recently dismissed by the user.
 */
export const resetCooldown = /*#__PURE__*/ command<[], void>("FedCm.resetCooldown", true)

/** Chrome waits for an answer: `Cdp.answer(FedCm.dialogShown, …)`. */
export const dialogShown = /*#__PURE__*/ question<"FedCm.dialogShown", Protocol.FedCm.DialogShownEvent>(
  "FedCm.dialogShown"
)

/**
 * Triggered when a dialog is closed, either by user action, JS abort,
 * or a command below.
 */
export const dialogClosed = /*#__PURE__*/ event<"FedCm.dialogClosed", Protocol.FedCm.DialogClosedEvent>(
  "FedCm.dialogClosed"
)
