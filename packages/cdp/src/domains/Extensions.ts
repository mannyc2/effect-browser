/**
 * Defines commands and events for browser extensions.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command } from "../internal/definitions.ts"

/** Runs an extension default action. */
export const triggerAction = /*#__PURE__*/ command<[params: Protocol.Extensions.TriggerActionRequest], void>(
  "Extensions.triggerAction",
  true
)

/**
 * Installs an unpacked extension from the filesystem similar to
 * --load-extension CLI flags. Returns extension ID once the extension
 * has been installed.
 */
export const loadUnpacked = /*#__PURE__*/ command<
  [params: Protocol.Extensions.LoadUnpackedRequest],
  Protocol.Extensions.LoadUnpackedResponse
>("Extensions.loadUnpacked")

/** Gets a list of all unpacked extensions. */
export const getExtensions = /*#__PURE__*/ command<[], Protocol.Extensions.GetExtensionsResponse>(
  "Extensions.getExtensions"
)

/** Uninstalls an unpacked extension (others not supported) from the profile. */
export const uninstall = /*#__PURE__*/ command<[params: Protocol.Extensions.UninstallRequest], void>(
  "Extensions.uninstall",
  true
)

/**
 * Gets data from extension storage in the given `storageArea`. If `keys` is
 * specified, these are used to filter the result.
 */
export const getStorageItems = /*#__PURE__*/ command<
  [params: Protocol.Extensions.GetStorageItemsRequest],
  Protocol.Extensions.GetStorageItemsResponse
>("Extensions.getStorageItems")

/** Removes `keys` from extension storage in the given `storageArea`. */
export const removeStorageItems = /*#__PURE__*/ command<[params: Protocol.Extensions.RemoveStorageItemsRequest], void>(
  "Extensions.removeStorageItems",
  true
)

/** Clears extension storage in the given `storageArea`. */
export const clearStorageItems = /*#__PURE__*/ command<[params: Protocol.Extensions.ClearStorageItemsRequest], void>(
  "Extensions.clearStorageItems",
  true
)

/**
 * Sets `values` in extension storage in the given `storageArea`. The provided `values`
 * will be merged with existing values in the storage area.
 */
export const setStorageItems = /*#__PURE__*/ command<[params: Protocol.Extensions.SetStorageItemsRequest], void>(
  "Extensions.setStorageItems",
  true
)
