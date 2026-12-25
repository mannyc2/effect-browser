/**
 * This domain facilitates obtaining document snapshots with DOM, layout, and style information.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command, keptOn } from "../internal/definitions.ts"

/** Disables DOM snapshot agent for the given page. */
export const disable = /*#__PURE__*/ command<[], void>("DOMSnapshot.disable", true)

/**
 * Enables DOM snapshot agent for the given page.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const enable = /*#__PURE__*/ keptOn<[], void>("DOMSnapshot.enable", {
  method: "DOMSnapshot.disable",
  params: {}
}, true)

/**
 * Returns a document snapshot, including the full DOM tree of the root node (including iframes,
 * template contents, and imported documents) in a flattened array, as well as layout and
 * white-listed computed style information for the nodes. Shadow DOM in the returned DOM tree is
 * flattened.
 * @deprecated
 */
export const getSnapshot = /*#__PURE__*/ command<
  [params: Protocol.DOMSnapshot.GetSnapshotRequest],
  Protocol.DOMSnapshot.GetSnapshotResponse
>("DOMSnapshot.getSnapshot")

/**
 * Returns a document snapshot, including the full DOM tree of the root node (including iframes,
 * template contents, and imported documents) in a flattened array, as well as layout and
 * white-listed computed style information for the nodes. Shadow DOM in the returned DOM tree is
 * flattened.
 */
export const captureSnapshot = /*#__PURE__*/ command<
  [params: Protocol.DOMSnapshot.CaptureSnapshotRequest],
  Protocol.DOMSnapshot.CaptureSnapshotResponse
>("DOMSnapshot.captureSnapshot")
