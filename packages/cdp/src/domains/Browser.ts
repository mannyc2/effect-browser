/**
 * The Browser domain defines methods and events for browser managing.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 */
import type { Protocol } from "devtools-protocol"
import { command, event } from "../internal/definitions.ts"

/**
 * Set permission settings for given embedding and embedded origins.
 * @experimental
 */
export const setPermission = /*#__PURE__*/ command<[params: Protocol.Browser.SetPermissionRequest], void>(
  "Browser.setPermission",
  true
)

/**
 * Grant specific permissions to the given origin and reject all others. Deprecated. Use
 * setPermission instead.
 * @deprecated
 * @experimental
 */
export const grantPermissions = /*#__PURE__*/ command<[params: Protocol.Browser.GrantPermissionsRequest], void>(
  "Browser.grantPermissions",
  true
)

/** Reset all permission management for all origins. */
export const resetPermissions = /*#__PURE__*/ command<[params?: Protocol.Browser.ResetPermissionsRequest], void>(
  "Browser.resetPermissions",
  true
)

/**
 * Set the behavior when downloading a file.
 * @experimental
 */
export const setDownloadBehavior = /*#__PURE__*/ command<[params: Protocol.Browser.SetDownloadBehaviorRequest], void>(
  "Browser.setDownloadBehavior",
  true
)

/**
 * Cancel a download if in progress
 * @experimental
 */
export const cancelDownload = /*#__PURE__*/ command<[params: Protocol.Browser.CancelDownloadRequest], void>(
  "Browser.cancelDownload",
  true
)

/** Close browser gracefully. */
export const close = /*#__PURE__*/ command<[], void>("Browser.close", true)

/**
 * Crashes browser on the main thread.
 * @experimental
 */
export const crash = /*#__PURE__*/ command<[], void>("Browser.crash", true)

/**
 * Crashes GPU process.
 * @experimental
 */
export const crashGpuProcess = /*#__PURE__*/ command<[], void>("Browser.crashGpuProcess", true)

/** Returns version information. */
export const getVersion = /*#__PURE__*/ command<[], Protocol.Browser.GetVersionResponse>("Browser.getVersion")

/**
 * Returns the command line switches for the browser process if, and only if
 * --enable-automation is on the commandline.
 * @experimental
 */
export const getBrowserCommandLine = /*#__PURE__*/ command<[], Protocol.Browser.GetBrowserCommandLineResponse>(
  "Browser.getBrowserCommandLine"
)

/**
 * Adds a mock camera in the shared video capture device list for
 * test automation. The mock camera is not scoped to a particular page or
 * frame and is removed when the DevTools session that created it disconnects.
 * Returns success after the video capture service confirms registration.
 * Does not wait for device-list updates or devicechange events in pages.
 * Registration failures are reported as errors.
 * @experimental
 */
export const addMockCamera = /*#__PURE__*/ command<[params: Protocol.Browser.AddMockCameraRequest], void>(
  "Browser.addMockCamera",
  true
)

/**
 * Get Chrome histograms.
 * @experimental
 */
export const getHistograms = /*#__PURE__*/ command<
  [params?: Protocol.Browser.GetHistogramsRequest],
  Protocol.Browser.GetHistogramsResponse
>("Browser.getHistograms")

/**
 * Get a Chrome histogram by name.
 * @experimental
 */
export const getHistogram = /*#__PURE__*/ command<
  [params: Protocol.Browser.GetHistogramRequest],
  Protocol.Browser.GetHistogramResponse
>("Browser.getHistogram")

/**
 * Get position and size of the browser window.
 * @experimental
 */
export const getWindowBounds = /*#__PURE__*/ command<
  [params: Protocol.Browser.GetWindowBoundsRequest],
  Protocol.Browser.GetWindowBoundsResponse
>("Browser.getWindowBounds")

/**
 * Get the browser window that contains the devtools target.
 * @experimental
 */
export const getWindowForTarget = /*#__PURE__*/ command<
  [params?: Protocol.Browser.GetWindowForTargetRequest],
  Protocol.Browser.GetWindowForTargetResponse
>("Browser.getWindowForTarget")

/**
 * Set position and/or size of the browser window.
 * @experimental
 */
export const setWindowBounds = /*#__PURE__*/ command<[params: Protocol.Browser.SetWindowBoundsRequest], void>(
  "Browser.setWindowBounds",
  true
)

/**
 * Set size of the browser contents resizing browser window as necessary.
 * @experimental
 */
export const setContentsSize = /*#__PURE__*/ command<[params: Protocol.Browser.SetContentsSizeRequest], void>(
  "Browser.setContentsSize",
  true
)

/**
 * Set dock tile details, platform-specific.
 * @experimental
 */
export const setDockTile = /*#__PURE__*/ command<[params?: Protocol.Browser.SetDockTileRequest], void>(
  "Browser.setDockTile",
  true
)

/**
 * Invoke custom browser commands used by telemetry.
 * @experimental
 */
export const executeBrowserCommand = /*#__PURE__*/ command<
  [params: Protocol.Browser.ExecuteBrowserCommandRequest],
  void
>("Browser.executeBrowserCommand", true)

/**
 * Gets the current globally-applied privacy control status
 * See https://www.w3.org/TR/gpc/#get-global-privacy-control
 * @experimental
 */
export const getGlobalPrivacyControl = /*#__PURE__*/ command<[], Protocol.Browser.GetGlobalPrivacyControlResponse>(
  "Browser.getGlobalPrivacyControl"
)

/**
 * Sets and then gets the current globally-applied privacy control status
 * See https://www.w3.org/TR/gpc/#set-global-privacy-control
 * @experimental
 */
export const setGlobalPrivacyControl = /*#__PURE__*/ command<
  [params: Protocol.Browser.SetGlobalPrivacyControlRequest],
  Protocol.Browser.SetGlobalPrivacyControlResponse
>("Browser.setGlobalPrivacyControl")

/**
 * Fired when page is about to start a download.
 * @experimental
 */
export const downloadWillBegin = /*#__PURE__*/ event<
  "Browser.downloadWillBegin",
  Protocol.Browser.DownloadWillBeginEvent
>("Browser.downloadWillBegin")

/**
 * Fired when download makes progress. Last call has |done| == true.
 * @experimental
 */
export const downloadProgress = /*#__PURE__*/ event<"Browser.downloadProgress", Protocol.Browser.DownloadProgressEvent>(
  "Browser.downloadProgress"
)
