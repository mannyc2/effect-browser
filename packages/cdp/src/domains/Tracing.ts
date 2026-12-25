/** Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it. */
import type { Protocol } from "devtools-protocol"
import { command, event, keptOn } from "../internal/definitions.ts"

/**
 * Returns a snapshot of the trace data recorded so far by the active tracing
 * session, without stopping it. Data sources are flushed before the snapshot
 * is taken.
 * @experimental
 */
export const clone = /*#__PURE__*/ command<[], Protocol.Tracing.CloneResponse>("Tracing.clone")

/** Stop trace events collection. */
export const end = /*#__PURE__*/ command<[], void>("Tracing.end", true)

/**
 * Flushes the data sources of the active tracing session into its trace
 * buffer, e.g. to make data sources that only emit data when flushed (such as
 * heap profilers) take a snapshot. The flushed data is part of the trace
 * returned by `end` or `clone`.
 * @experimental
 */
export const flush = /*#__PURE__*/ command<[], Protocol.Tracing.FlushResponse>("Tracing.flush")

/**
 * Gets supported tracing categories.
 * @experimental
 */
export const getCategories = /*#__PURE__*/ command<[], Protocol.Tracing.GetCategoriesResponse>("Tracing.getCategories")

/**
 * Return a descriptor for all available tracing categories.
 * @experimental
 */
export const getTrackEventDescriptor = /*#__PURE__*/ command<[], Protocol.Tracing.GetTrackEventDescriptorResponse>(
  "Tracing.getTrackEventDescriptor"
)

/**
 * Record a clock sync marker in the trace.
 * @experimental
 */
export const recordClockSyncMarker = /*#__PURE__*/ command<
  [params: Protocol.Tracing.RecordClockSyncMarkerRequest],
  void
>("Tracing.recordClockSyncMarker", true)

/**
 * Request a global memory dump.
 * @experimental
 */
export const requestMemoryDump = /*#__PURE__*/ command<
  [params?: Protocol.Tracing.RequestMemoryDumpRequest],
  Protocol.Tracing.RequestMemoryDumpResponse
>("Tracing.requestMemoryDump")

/**
 * Start trace events collection.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const start = /*#__PURE__*/ keptOn<[params?: Protocol.Tracing.StartRequest], void>("Tracing.start", {
  method: "Tracing.end",
  params: {}
}, true)

/** @experimental */
export const bufferUsage = /*#__PURE__*/ event<"Tracing.bufferUsage", Protocol.Tracing.BufferUsageEvent>(
  "Tracing.bufferUsage"
)

/**
 * Contains a bucket of collected trace events. When tracing is stopped collected events will be
 * sent as a sequence of dataCollected events followed by tracingComplete event.
 * @experimental
 */
export const dataCollected = /*#__PURE__*/ event<"Tracing.dataCollected", Protocol.Tracing.DataCollectedEvent>(
  "Tracing.dataCollected"
)

/**
 * Signals that tracing is stopped and there is no trace buffers pending flush, all data were
 * delivered via dataCollected events.
 */
export const tracingComplete = /*#__PURE__*/ event<"Tracing.tracingComplete", Protocol.Tracing.TracingCompleteEvent>(
  "Tracing.tracingComplete"
)
