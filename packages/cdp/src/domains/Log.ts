/**
 * Provides access to log entries.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 */
import type { Protocol } from "devtools-protocol"
import { command, event, keptOn } from "../internal/definitions.ts"

/** Clears the log. */
export const clear = /*#__PURE__*/ command<[], void>("Log.clear", true)

/** Disables log domain, prevents further log entries from being reported to the client. */
export const disable = /*#__PURE__*/ command<[], void>("Log.disable", true)

/**
 * Enables log domain, sends the entries collected so far to the client by means of the
 * `entryAdded` notification.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const enable = /*#__PURE__*/ keptOn<[], void>("Log.enable", { method: "Log.disable", params: {} }, true)

/**
 * start violation reporting.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const startViolationsReport = /*#__PURE__*/ keptOn<[params: Protocol.Log.StartViolationsReportRequest], void>(
  "Log.startViolationsReport",
  { method: "Log.stopViolationsReport", params: {} },
  true
)

/** Stop violation reporting. */
export const stopViolationsReport = /*#__PURE__*/ command<[], void>("Log.stopViolationsReport", true)

/** Issued when new message was logged. */
export const entryAdded = /*#__PURE__*/ event<"Log.entryAdded", Protocol.Log.EntryAddedEvent>("Log.entryAdded")
