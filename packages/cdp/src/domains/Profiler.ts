/** Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it. */
import type { Protocol } from "devtools-protocol"
import { command, event, keptOn } from "../internal/definitions.ts"

export const disable = /*#__PURE__*/ command<[], void>("Profiler.disable", true)

/** It stays on until the scope closes, or longer if another part of the program has it on too. */
export const enable = /*#__PURE__*/ keptOn<[], void>(
  "Profiler.enable",
  { method: "Profiler.disable", params: {} },
  true
)

/**
 * Collect coverage data for the current isolate. The coverage data may be incomplete due to
 * garbage collection.
 */
export const getBestEffortCoverage = /*#__PURE__*/ command<[], Protocol.Profiler.GetBestEffortCoverageResponse>(
  "Profiler.getBestEffortCoverage"
)

/** Changes CPU profiler sampling interval. Must be called before CPU profiles recording started. */
export const setSamplingInterval = /*#__PURE__*/ command<[params: Protocol.Profiler.SetSamplingIntervalRequest], void>(
  "Profiler.setSamplingInterval",
  true
)

/** It stays on until the scope closes, or longer if another part of the program has it on too. */
export const start = /*#__PURE__*/ keptOn<[], void>("Profiler.start", { method: "Profiler.stop", params: {} }, true)

/**
 * Enable precise code coverage. Coverage data for JavaScript executed before enabling precise code
 * coverage may be incomplete. Enabling prevents running optimized code and resets execution
 * counters.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const startPreciseCoverage = /*#__PURE__*/ keptOn<
  [params?: Protocol.Profiler.StartPreciseCoverageRequest],
  Protocol.Profiler.StartPreciseCoverageResponse
>("Profiler.startPreciseCoverage", { method: "Profiler.stopPreciseCoverage", params: {} })

export const stop = /*#__PURE__*/ command<[], Protocol.Profiler.StopResponse>("Profiler.stop")

/**
 * Disable precise code coverage. Disabling releases unnecessary execution count records and allows
 * executing optimized code.
 */
export const stopPreciseCoverage = /*#__PURE__*/ command<[], void>("Profiler.stopPreciseCoverage", true)

/**
 * Collect coverage data for the current isolate, and resets execution counters. Precise code
 * coverage needs to have started.
 */
export const takePreciseCoverage = /*#__PURE__*/ command<[], Protocol.Profiler.TakePreciseCoverageResponse>(
  "Profiler.takePreciseCoverage"
)

export const consoleProfileFinished = /*#__PURE__*/ event<
  "Profiler.consoleProfileFinished",
  Protocol.Profiler.ConsoleProfileFinishedEvent
>("Profiler.consoleProfileFinished")

/** Sent when new profile recording is started using console.profile() call. */
export const consoleProfileStarted = /*#__PURE__*/ event<
  "Profiler.consoleProfileStarted",
  Protocol.Profiler.ConsoleProfileStartedEvent
>("Profiler.consoleProfileStarted")

/**
 * Reports coverage delta since the last poll (either from an event like this, or from
 * `takePreciseCoverage` for the current isolate. May only be sent if precise code
 * coverage has been started. This event can be trigged by the embedder to, for example,
 * trigger collection of coverage data immediately at a certain point in time.
 * @experimental
 */
export const preciseCoverageDeltaUpdate = /*#__PURE__*/ event<
  "Profiler.preciseCoverageDeltaUpdate",
  Protocol.Profiler.PreciseCoverageDeltaUpdateEvent
>("Profiler.preciseCoverageDeltaUpdate")
