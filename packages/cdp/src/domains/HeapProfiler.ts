/**
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command, event, keptOn } from "../internal/definitions.ts"

/**
 * Enables console to refer to the node with given id via $x (see Command Line API for more details
 * $x functions).
 */
export const addInspectedHeapObject = /*#__PURE__*/ command<
  [params: Protocol.HeapProfiler.AddInspectedHeapObjectRequest],
  void
>("HeapProfiler.addInspectedHeapObject", true)

export const collectGarbage = /*#__PURE__*/ command<[], void>("HeapProfiler.collectGarbage", true)

export const disable = /*#__PURE__*/ command<[], void>("HeapProfiler.disable", true)

/** It stays on until the scope closes, or longer if another part of the program has it on too. */
export const enable = /*#__PURE__*/ keptOn<[], void>("HeapProfiler.enable", {
  method: "HeapProfiler.disable",
  params: {}
}, true)

export const getHeapObjectId = /*#__PURE__*/ command<
  [params: Protocol.HeapProfiler.GetHeapObjectIdRequest],
  Protocol.HeapProfiler.GetHeapObjectIdResponse
>("HeapProfiler.getHeapObjectId")

export const getObjectByHeapObjectId = /*#__PURE__*/ command<
  [params: Protocol.HeapProfiler.GetObjectByHeapObjectIdRequest],
  Protocol.HeapProfiler.GetObjectByHeapObjectIdResponse
>("HeapProfiler.getObjectByHeapObjectId")

export const getSamplingProfile = /*#__PURE__*/ command<[], Protocol.HeapProfiler.GetSamplingProfileResponse>(
  "HeapProfiler.getSamplingProfile"
)

/** It stays on until the scope closes, or longer if another part of the program has it on too. */
export const startSampling = /*#__PURE__*/ keptOn<[params?: Protocol.HeapProfiler.StartSamplingRequest], void>(
  "HeapProfiler.startSampling",
  { method: "HeapProfiler.stopSampling", params: {} },
  true
)

export const startTrackingHeapObjects = /*#__PURE__*/ command<
  [params?: Protocol.HeapProfiler.StartTrackingHeapObjectsRequest],
  void
>("HeapProfiler.startTrackingHeapObjects", true)

export const stopSampling = /*#__PURE__*/ command<[], Protocol.HeapProfiler.StopSamplingResponse>(
  "HeapProfiler.stopSampling"
)

export const stopTrackingHeapObjects = /*#__PURE__*/ command<
  [params?: Protocol.HeapProfiler.StopTrackingHeapObjectsRequest],
  void
>("HeapProfiler.stopTrackingHeapObjects", true)

export const takeHeapSnapshot = /*#__PURE__*/ command<[params?: Protocol.HeapProfiler.TakeHeapSnapshotRequest], void>(
  "HeapProfiler.takeHeapSnapshot",
  true
)

export const addHeapSnapshotChunk = /*#__PURE__*/ event<
  "HeapProfiler.addHeapSnapshotChunk",
  Protocol.HeapProfiler.AddHeapSnapshotChunkEvent
>("HeapProfiler.addHeapSnapshotChunk")

/** If heap objects tracking has been started then backend may send update for one or more fragments */
export const heapStatsUpdate = /*#__PURE__*/ event<
  "HeapProfiler.heapStatsUpdate",
  Protocol.HeapProfiler.HeapStatsUpdateEvent
>("HeapProfiler.heapStatsUpdate")

/**
 * If heap objects tracking has been started then backend regularly sends a current value for last
 * seen object id and corresponding timestamp. If the were changes in the heap since last event
 * then one or more heapStatsUpdate events will be sent before a new lastSeenObjectId event.
 */
export const lastSeenObjectId = /*#__PURE__*/ event<
  "HeapProfiler.lastSeenObjectId",
  Protocol.HeapProfiler.LastSeenObjectIdEvent
>("HeapProfiler.lastSeenObjectId")

export const reportHeapSnapshotProgress = /*#__PURE__*/ event<
  "HeapProfiler.reportHeapSnapshotProgress",
  Protocol.HeapProfiler.ReportHeapSnapshotProgressEvent
>("HeapProfiler.reportHeapSnapshotProgress")

export const resetProfiles = /*#__PURE__*/ event<"HeapProfiler.resetProfiles", void>("HeapProfiler.resetProfiles")
