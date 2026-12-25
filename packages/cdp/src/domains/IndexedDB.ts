/**
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command, keptOn } from "../internal/definitions.ts"

/** Clears all entries from an object store. */
export const clearObjectStore = /*#__PURE__*/ command<[params: Protocol.IndexedDB.ClearObjectStoreRequest], void>(
  "IndexedDB.clearObjectStore",
  true
)

/** Deletes a database. */
export const deleteDatabase = /*#__PURE__*/ command<[params: Protocol.IndexedDB.DeleteDatabaseRequest], void>(
  "IndexedDB.deleteDatabase",
  true
)

/** Delete a range of entries from an object store */
export const deleteObjectStoreEntries = /*#__PURE__*/ command<
  [params: Protocol.IndexedDB.DeleteObjectStoreEntriesRequest],
  void
>("IndexedDB.deleteObjectStoreEntries", true)

/** Disables events from backend. */
export const disable = /*#__PURE__*/ command<[], void>("IndexedDB.disable", true)

/**
 * Enables events from backend.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const enable = /*#__PURE__*/ keptOn<[], void>(
  "IndexedDB.enable",
  { method: "IndexedDB.disable", params: {} },
  true
)

/** Requests data from object store or index. */
export const requestData = /*#__PURE__*/ command<
  [params: Protocol.IndexedDB.RequestDataRequest],
  Protocol.IndexedDB.RequestDataResponse
>("IndexedDB.requestData")

/** Gets metadata of an object store. */
export const getMetadata = /*#__PURE__*/ command<
  [params: Protocol.IndexedDB.GetMetadataRequest],
  Protocol.IndexedDB.GetMetadataResponse
>("IndexedDB.getMetadata")

/** Requests database with given name in given frame. */
export const requestDatabase = /*#__PURE__*/ command<
  [params: Protocol.IndexedDB.RequestDatabaseRequest],
  Protocol.IndexedDB.RequestDatabaseResponse
>("IndexedDB.requestDatabase")

/** Requests database names for given security origin. */
export const requestDatabaseNames = /*#__PURE__*/ command<
  [params?: Protocol.IndexedDB.RequestDatabaseNamesRequest],
  Protocol.IndexedDB.RequestDatabaseNamesResponse
>("IndexedDB.requestDatabaseNames")
