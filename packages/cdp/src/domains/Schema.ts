/**
 * This domain is deprecated.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @deprecated
 */
import type { Protocol } from "devtools-protocol"
import { command } from "../internal/definitions.ts"

/** Returns supported domains. */
export const getDomains = /*#__PURE__*/ command<[], Protocol.Schema.GetDomainsResponse>("Schema.getDomains")
