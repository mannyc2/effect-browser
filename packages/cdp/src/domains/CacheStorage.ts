/**
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command } from "../internal/definitions.ts"

/** Deletes a cache. */
export const deleteCache = /*#__PURE__*/ command<[params: Protocol.CacheStorage.DeleteCacheRequest], void>(
  "CacheStorage.deleteCache",
  true
)

/** Deletes a cache entry. */
export const deleteEntry = /*#__PURE__*/ command<[params: Protocol.CacheStorage.DeleteEntryRequest], void>(
  "CacheStorage.deleteEntry",
  true
)

/** Requests cache names. */
export const requestCacheNames = /*#__PURE__*/ command<
  [params?: Protocol.CacheStorage.RequestCacheNamesRequest],
  Protocol.CacheStorage.RequestCacheNamesResponse
>("CacheStorage.requestCacheNames")

/** Fetches cache entry. */
export const requestCachedResponse = /*#__PURE__*/ command<
  [params: Protocol.CacheStorage.RequestCachedResponseRequest],
  Protocol.CacheStorage.RequestCachedResponseResponse
>("CacheStorage.requestCachedResponse")

/** Requests data from cache. */
export const requestEntries = /*#__PURE__*/ command<
  [params: Protocol.CacheStorage.RequestEntriesRequest],
  Protocol.CacheStorage.RequestEntriesResponse
>("CacheStorage.requestEntries")
