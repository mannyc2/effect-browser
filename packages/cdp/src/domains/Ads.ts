/**
 * A domain for ad-related metrics and data.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command } from "../internal/definitions.ts"

/** Retrieves ad metrics for the current page. */
export const getAdMetrics = /*#__PURE__*/ command<[], Protocol.Ads.GetAdMetricsResponse>("Ads.getAdMetrics")

/**
 * Retrieves ad scripts for the current page. To minimize payload size, this
 * only returns the newly tracked ad scripts since the last call to
 * getAdScripts (i.e., the delta).
 */
export const getAdScripts = /*#__PURE__*/ command<[], Protocol.Ads.GetAdScriptsResponse>("Ads.getAdScripts")
