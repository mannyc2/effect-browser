/**
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command } from "../internal/definitions.ts"

export const getDirectory = /*#__PURE__*/ command<
  [params: Protocol.FileSystem.GetDirectoryRequest],
  Protocol.FileSystem.GetDirectoryResponse
>("FileSystem.getDirectory")
