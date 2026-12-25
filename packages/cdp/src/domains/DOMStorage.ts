/**
 * Query and modify DOM storage.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command, event, keptOn } from "../internal/definitions.ts"

export const clear = /*#__PURE__*/ command<[params: Protocol.DOMStorage.ClearRequest], void>("DOMStorage.clear", true)

/** Disables storage tracking, prevents storage events from being sent to the client. */
export const disable = /*#__PURE__*/ command<[], void>("DOMStorage.disable", true)

/**
 * Enables storage tracking, storage events will now be delivered to the client.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const enable = /*#__PURE__*/ keptOn<[], void>(
  "DOMStorage.enable",
  { method: "DOMStorage.disable", params: {} },
  true
)

export const getDOMStorageItems = /*#__PURE__*/ command<
  [params: Protocol.DOMStorage.GetDOMStorageItemsRequest],
  Protocol.DOMStorage.GetDOMStorageItemsResponse
>("DOMStorage.getDOMStorageItems")

export const removeDOMStorageItem = /*#__PURE__*/ command<
  [params: Protocol.DOMStorage.RemoveDOMStorageItemRequest],
  void
>("DOMStorage.removeDOMStorageItem", true)

export const setDOMStorageItem = /*#__PURE__*/ command<[params: Protocol.DOMStorage.SetDOMStorageItemRequest], void>(
  "DOMStorage.setDOMStorageItem",
  true
)

export const domStorageItemAdded = /*#__PURE__*/ event<
  "DOMStorage.domStorageItemAdded",
  Protocol.DOMStorage.DomStorageItemAddedEvent
>("DOMStorage.domStorageItemAdded")

export const domStorageItemRemoved = /*#__PURE__*/ event<
  "DOMStorage.domStorageItemRemoved",
  Protocol.DOMStorage.DomStorageItemRemovedEvent
>("DOMStorage.domStorageItemRemoved")

export const domStorageItemUpdated = /*#__PURE__*/ event<
  "DOMStorage.domStorageItemUpdated",
  Protocol.DOMStorage.DomStorageItemUpdatedEvent
>("DOMStorage.domStorageItemUpdated")

export const domStorageItemsCleared = /*#__PURE__*/ event<
  "DOMStorage.domStorageItemsCleared",
  Protocol.DOMStorage.DomStorageItemsClearedEvent
>("DOMStorage.domStorageItemsCleared")
