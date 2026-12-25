/**
 * Defines commands and events for Autofill.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command, event, keptOn } from "../internal/definitions.ts"

/**
 * Trigger autofill on a form identified by the fieldId.
 * If the field and related form cannot be autofilled, returns an error.
 * Returns once the values have been applied to the form fields.
 */
export const trigger = /*#__PURE__*/ command<[params: Protocol.Autofill.TriggerRequest], void>("Autofill.trigger", true)

/** Set addresses so that developers can verify their forms implementation. */
export const setAddresses = /*#__PURE__*/ command<[params: Protocol.Autofill.SetAddressesRequest], void>(
  "Autofill.setAddresses",
  true
)

/** Disables autofill domain notifications. */
export const disable = /*#__PURE__*/ command<[], void>("Autofill.disable", true)

/**
 * Enables autofill domain notifications.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const enable = /*#__PURE__*/ keptOn<[], void>(
  "Autofill.enable",
  { method: "Autofill.disable", params: {} },
  true
)

/** Emitted when an address form is filled. */
export const addressFormFilled = /*#__PURE__*/ event<
  "Autofill.addressFormFilled",
  Protocol.Autofill.AddressFormFilledEvent
>("Autofill.addressFormFilled")
