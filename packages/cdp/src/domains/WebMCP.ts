/**
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command, event, keptOn } from "../internal/definitions.ts"

/**
 * Enables the WebMCP domain, allowing events to be sent. Enabling the domain will trigger a toolsAdded event for
 * all currently registered tools.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const enable = /*#__PURE__*/ keptOn<[], void>("WebMCP.enable", { method: "WebMCP.disable", params: {} }, true)

/** Disables the WebMCP domain. */
export const disable = /*#__PURE__*/ command<[], void>("WebMCP.disable", true)

/**
 * Invokes a registered tool. Exactly one of `toolId` and `toolName` must be specified; the command fails if both or
 * neither are.
 */
export const invokeTool = /*#__PURE__*/ command<
  [params: Protocol.WebMCP.InvokeToolRequest],
  Protocol.WebMCP.InvokeToolResponse
>("WebMCP.invokeTool")

/** Cancels a pending tool invocation. */
export const cancelInvocation = /*#__PURE__*/ command<[params: Protocol.WebMCP.CancelInvocationRequest], void>(
  "WebMCP.cancelInvocation",
  true
)

/** Event fired when new tools are added. */
export const toolsAdded = /*#__PURE__*/ event<"WebMCP.toolsAdded", Protocol.WebMCP.ToolsAddedEvent>("WebMCP.toolsAdded")

/** Event fired when tools are removed. */
export const toolsRemoved = /*#__PURE__*/ event<"WebMCP.toolsRemoved", Protocol.WebMCP.ToolsRemovedEvent>(
  "WebMCP.toolsRemoved"
)

/** Event fired when a tool invocation starts. */
export const toolInvoked = /*#__PURE__*/ event<"WebMCP.toolInvoked", Protocol.WebMCP.ToolInvokedEvent>(
  "WebMCP.toolInvoked"
)

/** Event fired when a tool invocation completes or fails. */
export const toolResponded = /*#__PURE__*/ event<"WebMCP.toolResponded", Protocol.WebMCP.ToolRespondedEvent>(
  "WebMCP.toolResponded"
)
