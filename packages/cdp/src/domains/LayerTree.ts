/**
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command, event, keptOn } from "../internal/definitions.ts"

/** Provides the reasons why the given layer was composited. */
export const compositingReasons = /*#__PURE__*/ command<
  [params: Protocol.LayerTree.CompositingReasonsRequest],
  Protocol.LayerTree.CompositingReasonsResponse
>("LayerTree.compositingReasons")

/** Disables compositing tree inspection. */
export const disable = /*#__PURE__*/ command<[], void>("LayerTree.disable", true)

/**
 * Enables compositing tree inspection.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const enable = /*#__PURE__*/ keptOn<[], void>(
  "LayerTree.enable",
  { method: "LayerTree.disable", params: {} },
  true
)

/** Returns the snapshot identifier. */
export const loadSnapshot = /*#__PURE__*/ command<
  [params: Protocol.LayerTree.LoadSnapshotRequest],
  Protocol.LayerTree.LoadSnapshotResponse
>("LayerTree.loadSnapshot")

/** Returns the layer snapshot identifier. */
export const makeSnapshot = /*#__PURE__*/ command<
  [params: Protocol.LayerTree.MakeSnapshotRequest],
  Protocol.LayerTree.MakeSnapshotResponse
>("LayerTree.makeSnapshot")

export const profileSnapshot = /*#__PURE__*/ command<
  [params: Protocol.LayerTree.ProfileSnapshotRequest],
  Protocol.LayerTree.ProfileSnapshotResponse
>("LayerTree.profileSnapshot")

/** Releases layer snapshot captured by the back-end. */
export const releaseSnapshot = /*#__PURE__*/ command<[params: Protocol.LayerTree.ReleaseSnapshotRequest], void>(
  "LayerTree.releaseSnapshot",
  true
)

/** Replays the layer snapshot and returns the resulting bitmap. */
export const replaySnapshot = /*#__PURE__*/ command<
  [params: Protocol.LayerTree.ReplaySnapshotRequest],
  Protocol.LayerTree.ReplaySnapshotResponse
>("LayerTree.replaySnapshot")

/** Replays the layer snapshot and returns canvas log. */
export const snapshotCommandLog = /*#__PURE__*/ command<
  [params: Protocol.LayerTree.SnapshotCommandLogRequest],
  Protocol.LayerTree.SnapshotCommandLogResponse
>("LayerTree.snapshotCommandLog")

export const layerPainted = /*#__PURE__*/ event<"LayerTree.layerPainted", Protocol.LayerTree.LayerPaintedEvent>(
  "LayerTree.layerPainted"
)

export const layerTreeDidChange = /*#__PURE__*/ event<
  "LayerTree.layerTreeDidChange",
  Protocol.LayerTree.LayerTreeDidChangeEvent
>("LayerTree.layerTreeDidChange")
