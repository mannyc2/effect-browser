/**
 * Input/Output operations for streams produced by DevTools.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 */
import type { Protocol } from "devtools-protocol"
import { command } from "../internal/definitions.ts"

/** Close the stream, discard any temporary backing storage. */
export const close = /*#__PURE__*/ command<[params: Protocol.IO.CloseRequest], void>("IO.close", true)

/** Read a chunk of the stream */
export const read = /*#__PURE__*/ command<[params: Protocol.IO.ReadRequest], Protocol.IO.ReadResponse>("IO.read")

/**
 * Return UUID of Blob object specified by a remote object id.
 * @deprecated
 */
export const resolveBlob = /*#__PURE__*/ command<
  [params: Protocol.IO.ResolveBlobRequest],
  Protocol.IO.ResolveBlobResponse
>("IO.resolveBlob")
