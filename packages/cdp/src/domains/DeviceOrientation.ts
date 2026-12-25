/**
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command } from "../internal/definitions.ts"

/** Clears the overridden Device Orientation. */
export const clearDeviceOrientationOverride = /*#__PURE__*/ command<[], void>(
  "DeviceOrientation.clearDeviceOrientationOverride",
  true
)

/** Overrides the Device Orientation. */
export const setDeviceOrientationOverride = /*#__PURE__*/ command<
  [params: Protocol.DeviceOrientation.SetDeviceOrientationOverrideRequest],
  void
>("DeviceOrientation.setDeviceOrientationOverride", true)
