/**
 * This domain emulates different environments for the page.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 */
import type { Protocol } from "devtools-protocol"
import { command, event } from "../internal/definitions.ts"

/**
 * Tells whether emulation is supported.
 * @deprecated
 */
export const canEmulate = /*#__PURE__*/ command<[], Protocol.Emulation.CanEmulateResponse>("Emulation.canEmulate")

/** Clears the overridden device metrics. */
export const clearDeviceMetricsOverride = /*#__PURE__*/ command<[], void>("Emulation.clearDeviceMetricsOverride", true)

/** Clears the overridden Geolocation Position and Error. */
export const clearGeolocationOverride = /*#__PURE__*/ command<[], void>("Emulation.clearGeolocationOverride", true)

/**
 * Requests that page scale factor is reset to initial values.
 * @experimental
 */
export const resetPageScaleFactor = /*#__PURE__*/ command<[], void>("Emulation.resetPageScaleFactor", true)

/**
 * Enables or disables simulating a focused and active page.
 * @experimental
 */
export const setFocusEmulationEnabled = /*#__PURE__*/ command<
  [params: Protocol.Emulation.SetFocusEmulationEnabledRequest],
  void
>("Emulation.setFocusEmulationEnabled", true)

/**
 * Automatically render all web contents using a dark theme.
 * @experimental
 */
export const setAutoDarkModeOverride = /*#__PURE__*/ command<
  [params?: Protocol.Emulation.SetAutoDarkModeOverrideRequest],
  void
>("Emulation.setAutoDarkModeOverride", true)

/** Enables CPU throttling to emulate slow CPUs. */
export const setCPUThrottlingRate = /*#__PURE__*/ command<
  [params: Protocol.Emulation.SetCPUThrottlingRateRequest],
  void
>("Emulation.setCPUThrottlingRate", true)

/**
 * Sets or clears an override of the default background color of the frame. This override is used
 * if the content does not specify one.
 */
export const setDefaultBackgroundColorOverride = /*#__PURE__*/ command<
  [params?: Protocol.Emulation.SetDefaultBackgroundColorOverrideRequest],
  void
>("Emulation.setDefaultBackgroundColorOverride", true)

/**
 * Overrides the values for env(safe-area-inset-*) and env(safe-area-max-inset-*). Unset values will cause the
 * respective variables to be undefined, even if previously overridden.
 * @experimental
 */
export const setSafeAreaInsetsOverride = /*#__PURE__*/ command<
  [params: Protocol.Emulation.SetSafeAreaInsetsOverrideRequest],
  void
>("Emulation.setSafeAreaInsetsOverride", true)

/**
 * Overrides the values of device screen dimensions (window.screen.width, window.screen.height,
 * window.innerWidth, window.innerHeight, and "device-width"/"device-height"-related CSS media
 * query results).
 */
export const setDeviceMetricsOverride = /*#__PURE__*/ command<
  [params: Protocol.Emulation.SetDeviceMetricsOverrideRequest],
  void
>("Emulation.setDeviceMetricsOverride", true)

/**
 * Start reporting the given posture value to the Device Posture API.
 * This override can also be set in setDeviceMetricsOverride().
 * @experimental
 */
export const setDevicePostureOverride = /*#__PURE__*/ command<
  [params: Protocol.Emulation.SetDevicePostureOverrideRequest],
  void
>("Emulation.setDevicePostureOverride", true)

/**
 * Clears a device posture override set with either setDeviceMetricsOverride()
 * or setDevicePostureOverride() and starts using posture information from the
 * platform again.
 * Does nothing if no override is set.
 * @experimental
 */
export const clearDevicePostureOverride = /*#__PURE__*/ command<[], void>("Emulation.clearDevicePostureOverride", true)

/**
 * Start using the given display features to pupulate the Viewport Segments API.
 * This override can also be set in setDeviceMetricsOverride().
 * @experimental
 */
export const setDisplayFeaturesOverride = /*#__PURE__*/ command<
  [params: Protocol.Emulation.SetDisplayFeaturesOverrideRequest],
  void
>("Emulation.setDisplayFeaturesOverride", true)

/**
 * Clears the display features override set with either setDeviceMetricsOverride()
 * or setDisplayFeaturesOverride() and starts using display features from the
 * platform again.
 * Does nothing if no override is set.
 * @experimental
 */
export const clearDisplayFeaturesOverride = /*#__PURE__*/ command<[], void>(
  "Emulation.clearDisplayFeaturesOverride",
  true
)

/** @experimental */
export const setScrollbarsHidden = /*#__PURE__*/ command<[params: Protocol.Emulation.SetScrollbarsHiddenRequest], void>(
  "Emulation.setScrollbarsHidden",
  true
)

/** @experimental */
export const setDocumentCookieDisabled = /*#__PURE__*/ command<
  [params: Protocol.Emulation.SetDocumentCookieDisabledRequest],
  void
>("Emulation.setDocumentCookieDisabled", true)

/** @experimental */
export const setEmitTouchEventsForMouse = /*#__PURE__*/ command<
  [params: Protocol.Emulation.SetEmitTouchEventsForMouseRequest],
  void
>("Emulation.setEmitTouchEventsForMouse", true)

/** Emulates the given media type or media feature for CSS media queries. */
export const setEmulatedMedia = /*#__PURE__*/ command<[params?: Protocol.Emulation.SetEmulatedMediaRequest], void>(
  "Emulation.setEmulatedMedia",
  true
)

/** Emulates the given vision deficiency. */
export const setEmulatedVisionDeficiency = /*#__PURE__*/ command<
  [params: Protocol.Emulation.SetEmulatedVisionDeficiencyRequest],
  void
>("Emulation.setEmulatedVisionDeficiency", true)

/** Emulates the given OS text scale. */
export const setEmulatedOSTextScale = /*#__PURE__*/ command<
  [params?: Protocol.Emulation.SetEmulatedOSTextScaleRequest],
  void
>("Emulation.setEmulatedOSTextScale", true)

/**
 * Overrides the Geolocation Position or Error. Omitting latitude, longitude or
 * accuracy emulates position unavailable.
 */
export const setGeolocationOverride = /*#__PURE__*/ command<
  [params?: Protocol.Emulation.SetGeolocationOverrideRequest],
  void
>("Emulation.setGeolocationOverride", true)

/** @experimental */
export const getOverriddenSensorInformation = /*#__PURE__*/ command<
  [params: Protocol.Emulation.GetOverriddenSensorInformationRequest],
  Protocol.Emulation.GetOverriddenSensorInformationResponse
>("Emulation.getOverriddenSensorInformation")

/**
 * Overrides a platform sensor of a given type. If |enabled| is true, calls to
 * Sensor.start() will use a virtual sensor as backend rather than fetching
 * data from a real hardware sensor. Otherwise, existing virtual
 * sensor-backend Sensor objects will fire an error event and new calls to
 * Sensor.start() will attempt to use a real sensor instead.
 * @experimental
 */
export const setSensorOverrideEnabled = /*#__PURE__*/ command<
  [params: Protocol.Emulation.SetSensorOverrideEnabledRequest],
  void
>("Emulation.setSensorOverrideEnabled", true)

/**
 * Updates the sensor readings reported by a sensor type previously overridden
 * by setSensorOverrideEnabled.
 * @experimental
 */
export const setSensorOverrideReadings = /*#__PURE__*/ command<
  [params: Protocol.Emulation.SetSensorOverrideReadingsRequest],
  void
>("Emulation.setSensorOverrideReadings", true)

/**
 * Overrides a pressure source of a given type, as used by the Compute
 * Pressure API, so that updates to PressureObserver.observe() are provided
 * via setPressureStateOverride instead of being retrieved from
 * platform-provided telemetry data.
 * @experimental
 */
export const setPressureSourceOverrideEnabled = /*#__PURE__*/ command<
  [params: Protocol.Emulation.SetPressureSourceOverrideEnabledRequest],
  void
>("Emulation.setPressureSourceOverrideEnabled", true)

/**
 * Provides a given pressure state that will be processed and eventually be
 * delivered to PressureObserver users. |source| must have been previously
 * overridden by setPressureSourceOverrideEnabled.
 * @experimental
 */
export const setPressureStateOverride = /*#__PURE__*/ command<
  [params: Protocol.Emulation.SetPressureStateOverrideRequest],
  void
>("Emulation.setPressureStateOverride", true)

/** Overrides the Idle state. */
export const setIdleOverride = /*#__PURE__*/ command<[params: Protocol.Emulation.SetIdleOverrideRequest], void>(
  "Emulation.setIdleOverride",
  true
)

/** Clears Idle state overrides. */
export const clearIdleOverride = /*#__PURE__*/ command<[], void>("Emulation.clearIdleOverride", true)

/**
 * Overrides value returned by the javascript navigator object.
 * @deprecated
 * @experimental
 */
export const setNavigatorOverrides = /*#__PURE__*/ command<
  [params: Protocol.Emulation.SetNavigatorOverridesRequest],
  void
>("Emulation.setNavigatorOverrides", true)

/**
 * Sets a specified page scale factor.
 * @experimental
 */
export const setPageScaleFactor = /*#__PURE__*/ command<[params: Protocol.Emulation.SetPageScaleFactorRequest], void>(
  "Emulation.setPageScaleFactor",
  true
)

/** Switches script execution in the page. */
export const setScriptExecutionDisabled = /*#__PURE__*/ command<
  [params: Protocol.Emulation.SetScriptExecutionDisabledRequest],
  void
>("Emulation.setScriptExecutionDisabled", true)

/** Enables touch on platforms which do not support them. */
export const setTouchEmulationEnabled = /*#__PURE__*/ command<
  [params: Protocol.Emulation.SetTouchEmulationEnabledRequest],
  void
>("Emulation.setTouchEmulationEnabled", true)

/**
 * Turns on virtual time for all frames (replacing real-time with a synthetic time source) and sets
 * the current virtual time policy.  Note this supersedes any previous time budget.
 * @experimental
 */
export const setVirtualTimePolicy = /*#__PURE__*/ command<
  [params: Protocol.Emulation.SetVirtualTimePolicyRequest],
  Protocol.Emulation.SetVirtualTimePolicyResponse
>("Emulation.setVirtualTimePolicy")

/**
 * Overrides default host system locale with the specified one.
 * @experimental
 */
export const setLocaleOverride = /*#__PURE__*/ command<[params?: Protocol.Emulation.SetLocaleOverrideRequest], void>(
  "Emulation.setLocaleOverride",
  true
)

/** Overrides default host system timezone with the specified one. */
export const setTimezoneOverride = /*#__PURE__*/ command<[params: Protocol.Emulation.SetTimezoneOverrideRequest], void>(
  "Emulation.setTimezoneOverride",
  true
)

/**
 * Resizes the frame/viewport of the page. Note that this does not affect the frame's container
 * (e.g. browser window). Can be used to produce screenshots of the specified size. Not supported
 * on Android.
 * @deprecated
 * @experimental
 */
export const setVisibleSize = /*#__PURE__*/ command<[params: Protocol.Emulation.SetVisibleSizeRequest], void>(
  "Emulation.setVisibleSize",
  true
)

/** @experimental */
export const setDisabledImageTypes = /*#__PURE__*/ command<
  [params: Protocol.Emulation.SetDisabledImageTypesRequest],
  void
>("Emulation.setDisabledImageTypes", true)

/**
 * Override the value of navigator.connection.saveData
 * @experimental
 */
export const setDataSaverOverride = /*#__PURE__*/ command<
  [params?: Protocol.Emulation.SetDataSaverOverrideRequest],
  void
>("Emulation.setDataSaverOverride", true)

/** @experimental */
export const setHardwareConcurrencyOverride = /*#__PURE__*/ command<
  [params: Protocol.Emulation.SetHardwareConcurrencyOverrideRequest],
  void
>("Emulation.setHardwareConcurrencyOverride", true)

/**
 * Overrides the value of navigator.cpuPerformance
 * @experimental
 */
export const setCPUPerformanceOverride = /*#__PURE__*/ command<
  [params?: Protocol.Emulation.SetCPUPerformanceOverrideRequest],
  void
>("Emulation.setCPUPerformanceOverride", true)

/**
 * Allows overriding user agent with the given string.
 * `userAgentMetadata` must be set for Client Hint headers to be sent.
 */
export const setUserAgentOverride = /*#__PURE__*/ command<
  [params: Protocol.Emulation.SetUserAgentOverrideRequest],
  void
>("Emulation.setUserAgentOverride", true)

/**
 * Allows overriding the automation flag.
 * @experimental
 */
export const setAutomationOverride = /*#__PURE__*/ command<
  [params: Protocol.Emulation.SetAutomationOverrideRequest],
  void
>("Emulation.setAutomationOverride", true)

/**
 * Allows overriding the difference between the small and large viewport sizes, which determine the
 * value of the `svh` and `lvh` unit, respectively. Only supported for top-level frames.
 * @experimental
 */
export const setSmallViewportHeightDifferenceOverride = /*#__PURE__*/ command<
  [params: Protocol.Emulation.SetSmallViewportHeightDifferenceOverrideRequest],
  void
>("Emulation.setSmallViewportHeightDifferenceOverride", true)

/**
 * Returns device's screen configuration. In headful mode, the physical screens configuration is returned,
 * whereas in headless mode, a virtual headless screen configuration is provided instead.
 * @experimental
 */
export const getScreenInfos = /*#__PURE__*/ command<[], Protocol.Emulation.GetScreenInfosResponse>(
  "Emulation.getScreenInfos"
)

/**
 * Add a new screen to the device. Only supported in headless mode.
 * @experimental
 */
export const addScreen = /*#__PURE__*/ command<
  [params: Protocol.Emulation.AddScreenRequest],
  Protocol.Emulation.AddScreenResponse
>("Emulation.addScreen")

/**
 * Updates specified screen parameters. Only supported in headless mode.
 * @experimental
 */
export const updateScreen = /*#__PURE__*/ command<
  [params: Protocol.Emulation.UpdateScreenRequest],
  Protocol.Emulation.UpdateScreenResponse
>("Emulation.updateScreen")

/**
 * Remove screen from the device. Only supported in headless mode.
 * @experimental
 */
export const removeScreen = /*#__PURE__*/ command<[params: Protocol.Emulation.RemoveScreenRequest], void>(
  "Emulation.removeScreen",
  true
)

/**
 * Set primary screen. Only supported in headless mode.
 * Note that this changes the coordinate system origin to the top-left
 * of the new primary screen, updating the bounds and work areas
 * of all existing screens accordingly.
 * @experimental
 */
export const setPrimaryScreen = /*#__PURE__*/ command<[params: Protocol.Emulation.SetPrimaryScreenRequest], void>(
  "Emulation.setPrimaryScreen",
  true
)

/**
 * Notification sent after the virtual time budget for the current VirtualTimePolicy has run out.
 * @experimental
 */
export const virtualTimeBudgetExpired = /*#__PURE__*/ event<"Emulation.virtualTimeBudgetExpired", void>(
  "Emulation.virtualTimeBudgetExpired"
)

/**
 * Fired when a page calls screen.orientation.lock() or screen.orientation.unlock()
 * while device emulation is enabled. This allows the DevTools frontend to update the
 * emulated device orientation accordingly.
 * @experimental
 */
export const screenOrientationLockChanged = /*#__PURE__*/ event<
  "Emulation.screenOrientationLockChanged",
  Protocol.Emulation.ScreenOrientationLockChangedEvent
>("Emulation.screenOrientationLockChanged")
