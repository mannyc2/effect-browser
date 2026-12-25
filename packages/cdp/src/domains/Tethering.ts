/**
 * The Tethering domain defines methods and events for browser port binding.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command, event } from "../internal/definitions.ts"

/** Request browser port binding. */
export const bind = /*#__PURE__*/ command<[params: Protocol.Tethering.BindRequest], void>("Tethering.bind", true)

/** Request browser port unbinding. */
export const unbind = /*#__PURE__*/ command<[params: Protocol.Tethering.UnbindRequest], void>("Tethering.unbind", true)

/** Informs that port was successfully bound and got a specified connection id. */
export const accepted = /*#__PURE__*/ event<"Tethering.accepted", Protocol.Tethering.AcceptedEvent>(
  "Tethering.accepted"
)
