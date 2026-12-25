/**
 * The SystemInfo domain defines methods and events for querying low-level system information.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command } from "../internal/definitions.ts"

/** Returns information about the system. */
export const getInfo = /*#__PURE__*/ command<[], Protocol.SystemInfo.GetInfoResponse>("SystemInfo.getInfo")

/** Returns information about the feature state. */
export const getFeatureState = /*#__PURE__*/ command<
  [params: Protocol.SystemInfo.GetFeatureStateRequest],
  Protocol.SystemInfo.GetFeatureStateResponse
>("SystemInfo.getFeatureState")

/**
 * Returns the scrollbar types that `Emulation.setDeviceMetricsOverride`
 * supports on this platform.
 */
export const getSupportedScrollbarTypes = /*#__PURE__*/ command<
  [],
  Protocol.SystemInfo.GetSupportedScrollbarTypesResponse
>("SystemInfo.getSupportedScrollbarTypes")

/** Returns information about all running processes. */
export const getProcessInfo = /*#__PURE__*/ command<[], Protocol.SystemInfo.GetProcessInfoResponse>(
  "SystemInfo.getProcessInfo"
)
