/**
 * This domain is deprecated - use Runtime or Log instead.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @deprecated
 */
import type { Protocol } from "devtools-protocol"
import { command, event, keptOn } from "../internal/definitions.ts"

/** Does nothing. */
export const clearMessages = /*#__PURE__*/ command<[], void>("Console.clearMessages", true)

/** Disables console domain, prevents further console messages from being reported to the client. */
export const disable = /*#__PURE__*/ command<[], void>("Console.disable", true)

/**
 * Enables console domain, sends the messages collected so far to the client by means of the
 * `messageAdded` notification.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const enable = /*#__PURE__*/ keptOn<[], void>("Console.enable", { method: "Console.disable", params: {} }, true)

/** Issued when new console message is added. */
export const messageAdded = /*#__PURE__*/ event<"Console.messageAdded", Protocol.Console.MessageAddedEvent>(
  "Console.messageAdded"
)
