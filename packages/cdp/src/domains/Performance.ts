/** Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it. */
import type { Protocol } from "devtools-protocol"
import { command, event, keptOn } from "../internal/definitions.ts"

/** Disable collecting and reporting metrics. */
export const disable = /*#__PURE__*/ command<[], void>("Performance.disable", true)

/**
 * Enable collecting and reporting metrics.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const enable = /*#__PURE__*/ keptOn<[params?: Protocol.Performance.EnableRequest], void>("Performance.enable", {
  method: "Performance.disable",
  params: {}
}, true)

/**
 * Sets time domain to use for collecting and reporting duration metrics.
 * Note that this must be called before enabling metrics collection. Calling
 * this method while metrics collection is enabled returns an error.
 * @deprecated
 * @experimental
 */
export const setTimeDomain = /*#__PURE__*/ command<[params: Protocol.Performance.SetTimeDomainRequest], void>(
  "Performance.setTimeDomain",
  true
)

/** Retrieve current values of run-time metrics. */
export const getMetrics = /*#__PURE__*/ command<[], Protocol.Performance.GetMetricsResponse>("Performance.getMetrics")

/** Current values of the metrics. */
export const metrics = /*#__PURE__*/ event<"Performance.metrics", Protocol.Performance.MetricsEvent>(
  "Performance.metrics"
)
