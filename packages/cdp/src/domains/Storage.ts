/**
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command, event } from "../internal/definitions.ts"

/**
 * Returns a storage key given a frame id.
 * Deprecated. Please use Storage.getStorageKey instead.
 * @deprecated
 */
export const getStorageKeyForFrame = /*#__PURE__*/ command<
  [params: Protocol.Storage.GetStorageKeyForFrameRequest],
  Protocol.Storage.GetStorageKeyForFrameResponse
>("Storage.getStorageKeyForFrame")

/**
 * Returns storage key for the given frame. If no frame ID is provided,
 * the storage key of the target executing this command is returned.
 * @experimental
 */
export const getStorageKey = /*#__PURE__*/ command<
  [params?: Protocol.Storage.GetStorageKeyRequest],
  Protocol.Storage.GetStorageKeyResponse
>("Storage.getStorageKey")

/** Clears storage for origin. */
export const clearDataForOrigin = /*#__PURE__*/ command<[params: Protocol.Storage.ClearDataForOriginRequest], void>(
  "Storage.clearDataForOrigin",
  true
)

/** Clears storage for storage key. */
export const clearDataForStorageKey = /*#__PURE__*/ command<
  [params: Protocol.Storage.ClearDataForStorageKeyRequest],
  void
>("Storage.clearDataForStorageKey", true)

/** Returns all browser cookies. */
export const getCookies = /*#__PURE__*/ command<
  [params?: Protocol.Storage.GetCookiesRequest],
  Protocol.Storage.GetCookiesResponse
>("Storage.getCookies")

/** Sets given cookies. */
export const setCookies = /*#__PURE__*/ command<[params: Protocol.Storage.SetCookiesRequest], void>(
  "Storage.setCookies",
  true
)

/** Clears cookies. */
export const clearCookies = /*#__PURE__*/ command<[params?: Protocol.Storage.ClearCookiesRequest], void>(
  "Storage.clearCookies",
  true
)

/** Returns usage and quota in bytes. */
export const getUsageAndQuota = /*#__PURE__*/ command<
  [params: Protocol.Storage.GetUsageAndQuotaRequest],
  Protocol.Storage.GetUsageAndQuotaResponse
>("Storage.getUsageAndQuota")

/**
 * Override quota for the specified origin
 * @experimental
 */
export const overrideQuotaForOrigin = /*#__PURE__*/ command<
  [params: Protocol.Storage.OverrideQuotaForOriginRequest],
  void
>("Storage.overrideQuotaForOrigin", true)

/** Registers origin to be notified when an update occurs to its cache storage list. */
export const trackCacheStorageForOrigin = /*#__PURE__*/ command<
  [params: Protocol.Storage.TrackCacheStorageForOriginRequest],
  void
>("Storage.trackCacheStorageForOrigin", true)

/** Registers storage key to be notified when an update occurs to its cache storage list. */
export const trackCacheStorageForStorageKey = /*#__PURE__*/ command<
  [params: Protocol.Storage.TrackCacheStorageForStorageKeyRequest],
  void
>("Storage.trackCacheStorageForStorageKey", true)

/** Registers origin to be notified when an update occurs to its IndexedDB. */
export const trackIndexedDBForOrigin = /*#__PURE__*/ command<
  [params: Protocol.Storage.TrackIndexedDBForOriginRequest],
  void
>("Storage.trackIndexedDBForOrigin", true)

/** Registers storage key to be notified when an update occurs to its IndexedDB. */
export const trackIndexedDBForStorageKey = /*#__PURE__*/ command<
  [params: Protocol.Storage.TrackIndexedDBForStorageKeyRequest],
  void
>("Storage.trackIndexedDBForStorageKey", true)

/** Unregisters origin from receiving notifications for cache storage. */
export const untrackCacheStorageForOrigin = /*#__PURE__*/ command<
  [params: Protocol.Storage.UntrackCacheStorageForOriginRequest],
  void
>("Storage.untrackCacheStorageForOrigin", true)

/** Unregisters storage key from receiving notifications for cache storage. */
export const untrackCacheStorageForStorageKey = /*#__PURE__*/ command<
  [params: Protocol.Storage.UntrackCacheStorageForStorageKeyRequest],
  void
>("Storage.untrackCacheStorageForStorageKey", true)

/** Unregisters origin from receiving notifications for IndexedDB. */
export const untrackIndexedDBForOrigin = /*#__PURE__*/ command<
  [params: Protocol.Storage.UntrackIndexedDBForOriginRequest],
  void
>("Storage.untrackIndexedDBForOrigin", true)

/** Unregisters storage key from receiving notifications for IndexedDB. */
export const untrackIndexedDBForStorageKey = /*#__PURE__*/ command<
  [params: Protocol.Storage.UntrackIndexedDBForStorageKeyRequest],
  void
>("Storage.untrackIndexedDBForStorageKey", true)

/**
 * Returns the number of stored Trust Tokens per issuer for the
 * current browsing context.
 * @experimental
 */
export const getTrustTokens = /*#__PURE__*/ command<[], Protocol.Storage.GetTrustTokensResponse>(
  "Storage.getTrustTokens"
)

/**
 * Removes all Trust Tokens issued by the provided issuerOrigin.
 * Leaves other stored data, including the issuer's Redemption Records, intact.
 * @experimental
 */
export const clearTrustTokens = /*#__PURE__*/ command<
  [params: Protocol.Storage.ClearTrustTokensRequest],
  Protocol.Storage.ClearTrustTokensResponse
>("Storage.clearTrustTokens")

/**
 * Returns all stored Private Verification Tokens for the current browsing
 * context.
 * @experimental
 */
export const getPrivateVerificationTokens = /*#__PURE__*/ command<
  [],
  Protocol.Storage.GetPrivateVerificationTokensResponse
>("Storage.getPrivateVerificationTokens")

/**
 * Returns the configured Private Verification Tokens issuers and their redeemer
 * origins.
 * @experimental
 */
export const getPrivateVerificationTokensIssuerConfigs = /*#__PURE__*/ command<
  [],
  Protocol.Storage.GetPrivateVerificationTokensIssuerConfigsResponse
>("Storage.getPrivateVerificationTokensIssuerConfigs")

/**
 * Removes all Private Verification Tokens issued by the provided issuerOrigin.
 * @experimental
 */
export const clearPrivateVerificationTokens = /*#__PURE__*/ command<
  [params: Protocol.Storage.ClearPrivateVerificationTokensRequest],
  void
>("Storage.clearPrivateVerificationTokens", true)

/**
 * Removes a specific Private Verification Token by its ID.
 * @experimental
 */
export const deletePrivateVerificationToken = /*#__PURE__*/ command<
  [params: Protocol.Storage.DeletePrivateVerificationTokenRequest],
  void
>("Storage.deletePrivateVerificationToken", true)

/**
 * Set tracking for Private Verification Tokens.
 * @experimental
 */
export const setPrivateVerificationTokensTracking = /*#__PURE__*/ command<
  [params: Protocol.Storage.SetPrivateVerificationTokensTrackingRequest],
  void
>("Storage.setPrivateVerificationTokensTracking", true)

/**
 * Set tracking for a storage key's buckets.
 * @experimental
 */
export const setStorageBucketTracking = /*#__PURE__*/ command<
  [params: Protocol.Storage.SetStorageBucketTrackingRequest],
  void
>("Storage.setStorageBucketTracking", true)

/**
 * Deletes the Storage Bucket with the given storage key and bucket name.
 * @experimental
 */
export const deleteStorageBucket = /*#__PURE__*/ command<[params: Protocol.Storage.DeleteStorageBucketRequest], void>(
  "Storage.deleteStorageBucket",
  true
)

/**
 * Deletes state for sites identified as potential bounce trackers, immediately.
 * @experimental
 */
export const runBounceTrackingMitigations = /*#__PURE__*/ command<
  [],
  Protocol.Storage.RunBounceTrackingMitigationsResponse
>("Storage.runBounceTrackingMitigations")

/** A cache's contents have been modified. */
export const cacheStorageContentUpdated = /*#__PURE__*/ event<
  "Storage.cacheStorageContentUpdated",
  Protocol.Storage.CacheStorageContentUpdatedEvent
>("Storage.cacheStorageContentUpdated")

/** A cache has been added/deleted. */
export const cacheStorageListUpdated = /*#__PURE__*/ event<
  "Storage.cacheStorageListUpdated",
  Protocol.Storage.CacheStorageListUpdatedEvent
>("Storage.cacheStorageListUpdated")

/** The origin's IndexedDB object store has been modified. */
export const indexedDBContentUpdated = /*#__PURE__*/ event<
  "Storage.indexedDBContentUpdated",
  Protocol.Storage.IndexedDBContentUpdatedEvent
>("Storage.indexedDBContentUpdated")

/** The origin's IndexedDB database list has been modified. */
export const indexedDBListUpdated = /*#__PURE__*/ event<
  "Storage.indexedDBListUpdated",
  Protocol.Storage.IndexedDBListUpdatedEvent
>("Storage.indexedDBListUpdated")

export const storageBucketCreatedOrUpdated = /*#__PURE__*/ event<
  "Storage.storageBucketCreatedOrUpdated",
  Protocol.Storage.StorageBucketCreatedOrUpdatedEvent
>("Storage.storageBucketCreatedOrUpdated")

export const storageBucketDeleted = /*#__PURE__*/ event<
  "Storage.storageBucketDeleted",
  Protocol.Storage.StorageBucketDeletedEvent
>("Storage.storageBucketDeleted")

/**
 * Private Verification Tokens have been stored or deleted.
 * @experimental
 */
export const privateVerificationTokensUpdated = /*#__PURE__*/ event<"Storage.privateVerificationTokensUpdated", void>(
  "Storage.privateVerificationTokensUpdated"
)
