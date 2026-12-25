/**
 * Actions and events related to the inspected page belong to the page domain.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 */
import type { Protocol } from "devtools-protocol"
import { command, event, keptOn, question } from "../internal/definitions.ts"

/**
 * Deprecated, please use addScriptToEvaluateOnNewDocument instead.
 * @deprecated
 * @experimental
 */
export const addScriptToEvaluateOnLoad = /*#__PURE__*/ command<
  [params: Protocol.Page.AddScriptToEvaluateOnLoadRequest],
  Protocol.Page.AddScriptToEvaluateOnLoadResponse
>("Page.addScriptToEvaluateOnLoad")

/** Evaluates given script in every frame upon creation (before loading frame's scripts). */
export const addScriptToEvaluateOnNewDocument = /*#__PURE__*/ command<
  [params: Protocol.Page.AddScriptToEvaluateOnNewDocumentRequest],
  Protocol.Page.AddScriptToEvaluateOnNewDocumentResponse
>("Page.addScriptToEvaluateOnNewDocument")

/** Brings page to front (activates tab). */
export const bringToFront = /*#__PURE__*/ command<[], void>("Page.bringToFront", true)

/** Capture page screenshot. */
export const captureScreenshot = /*#__PURE__*/ command<
  [params?: Protocol.Page.CaptureScreenshotRequest],
  Protocol.Page.CaptureScreenshotResponse
>("Page.captureScreenshot")

/**
 * Returns a snapshot of the page as a string. For MHTML format, the serialization includes
 * iframes, shadow DOM, external resources, and element-inline styles.
 * @experimental
 */
export const captureSnapshot = /*#__PURE__*/ command<
  [params?: Protocol.Page.CaptureSnapshotRequest],
  Protocol.Page.CaptureSnapshotResponse
>("Page.captureSnapshot")

/**
 * Clears the overridden device metrics.
 * @deprecated
 * @experimental
 */
export const clearDeviceMetricsOverride = /*#__PURE__*/ command<[], void>("Page.clearDeviceMetricsOverride", true)

/**
 * Clears the overridden Device Orientation.
 * @deprecated
 * @experimental
 */
export const clearDeviceOrientationOverride = /*#__PURE__*/ command<[], void>(
  "Page.clearDeviceOrientationOverride",
  true
)

/**
 * Clears the overridden Geolocation Position and Error.
 * @deprecated
 */
export const clearGeolocationOverride = /*#__PURE__*/ command<[], void>("Page.clearGeolocationOverride", true)

/** Creates an isolated world for the given frame. */
export const createIsolatedWorld = /*#__PURE__*/ command<
  [params: Protocol.Page.CreateIsolatedWorldRequest],
  Protocol.Page.CreateIsolatedWorldResponse
>("Page.createIsolatedWorld")

/**
 * Deletes browser cookie with given name, domain and path.
 * @deprecated
 * @experimental
 */
export const deleteCookie = /*#__PURE__*/ command<[params: Protocol.Page.DeleteCookieRequest], void>(
  "Page.deleteCookie",
  true
)

/** Disables page domain notifications. */
export const disable = /*#__PURE__*/ command<[], void>("Page.disable", true)

/**
 * Enables page domain notifications.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const enable = /*#__PURE__*/ keptOn<[params?: Protocol.Page.EnableRequest], void>("Page.enable", {
  method: "Page.disable",
  params: {}
}, true)

/**
 * Gets the processed manifest for this current document.
 *   This API always waits for the manifest to be loaded.
 *   If manifestId is provided, and it does not match the manifest of the
 *     current document, this API errors out.
 *   If there is not a loaded page, this API errors out immediately.
 */
export const getAppManifest = /*#__PURE__*/ command<
  [params?: Protocol.Page.GetAppManifestRequest],
  Protocol.Page.GetAppManifestResponse
>("Page.getAppManifest")

/** @experimental */
export const getInstallabilityErrors = /*#__PURE__*/ command<[], Protocol.Page.GetInstallabilityErrorsResponse>(
  "Page.getInstallabilityErrors"
)

/**
 * Deprecated because it's not guaranteed that the returned icon is in fact the one used for PWA installation.
 * @deprecated
 * @experimental
 */
export const getManifestIcons = /*#__PURE__*/ command<[], Protocol.Page.GetManifestIconsResponse>(
  "Page.getManifestIcons"
)

/**
 * Returns the unique (PWA) app id, along with IWA bundle ID and parent app info.
 * Only returns values if the feature flag 'WebAppEnableManifestId' is enabled
 * @experimental
 */
export const getAppId = /*#__PURE__*/ command<[], Protocol.Page.GetAppIdResponse>("Page.getAppId")

/**
 * Returns the list of installed child Sub-Apps for the inspected parent app.
 * @experimental
 */
export const getSubApps = /*#__PURE__*/ command<[], Protocol.Page.GetSubAppsResponse>("Page.getSubApps")

/**
 * Returns the list of sibling Sub-Apps sharing the same parent app if the inspected context is a Sub-App.
 * @experimental
 */
export const getSiblingSubApps = /*#__PURE__*/ command<[], Protocol.Page.GetSiblingSubAppsResponse>(
  "Page.getSiblingSubApps"
)

/** @experimental */
export const getAdScriptAncestry = /*#__PURE__*/ command<
  [params: Protocol.Page.GetAdScriptAncestryRequest],
  Protocol.Page.GetAdScriptAncestryResponse
>("Page.getAdScriptAncestry")

/**
 * Returns the words that the frame's document added to its spell check custom
 * dictionary with `document.spellCheckCustomDictionary.addWords()`, sorted,
 * in the form the browser stores them, which can differ from the strings the
 * page supplied (e.g. normalized). Page script cannot read the dictionary
 * back; this lets developers inspect it.
 * @experimental
 */
export const getSpellCheckCustomDictionary = /*#__PURE__*/ command<
  [params: Protocol.Page.GetSpellCheckCustomDictionaryRequest],
  Protocol.Page.GetSpellCheckCustomDictionaryResponse
>("Page.getSpellCheckCustomDictionary")

/** Returns present frame tree structure. */
export const getFrameTree = /*#__PURE__*/ command<[], Protocol.Page.GetFrameTreeResponse>("Page.getFrameTree")

/** Returns metrics relating to the layouting of the page, such as viewport bounds/scale. */
export const getLayoutMetrics = /*#__PURE__*/ command<[], Protocol.Page.GetLayoutMetricsResponse>(
  "Page.getLayoutMetrics"
)

/** Returns navigation history for the current page. */
export const getNavigationHistory = /*#__PURE__*/ command<[], Protocol.Page.GetNavigationHistoryResponse>(
  "Page.getNavigationHistory"
)

/** Resets navigation history for the current page. */
export const resetNavigationHistory = /*#__PURE__*/ command<[], void>("Page.resetNavigationHistory", true)

/**
 * Returns content of the given resource.
 * @experimental
 */
export const getResourceContent = /*#__PURE__*/ command<
  [params: Protocol.Page.GetResourceContentRequest],
  Protocol.Page.GetResourceContentResponse
>("Page.getResourceContent")

/**
 * Returns present frame / resource tree structure.
 * @experimental
 */
export const getResourceTree = /*#__PURE__*/ command<[], Protocol.Page.GetResourceTreeResponse>("Page.getResourceTree")

/** Accepts or dismisses a JavaScript initiated dialog (alert, confirm, prompt, or onbeforeunload). */
export const handleJavaScriptDialog = /*#__PURE__*/ command<
  [params: Protocol.Page.HandleJavaScriptDialogRequest],
  void
>("Page.handleJavaScriptDialog", true)

/** Navigates current page to the given URL. */
export const navigate = /*#__PURE__*/ command<[params: Protocol.Page.NavigateRequest], Protocol.Page.NavigateResponse>(
  "Page.navigate"
)

/** Navigates current page to the given history entry. */
export const navigateToHistoryEntry = /*#__PURE__*/ command<
  [params: Protocol.Page.NavigateToHistoryEntryRequest],
  void
>("Page.navigateToHistoryEntry", true)

/** Print page as PDF. */
export const printToPDF = /*#__PURE__*/ command<
  [params?: Protocol.Page.PrintToPDFRequest],
  Protocol.Page.PrintToPDFResponse
>("Page.printToPDF")

/** Reloads given page optionally ignoring the cache. */
export const reload = /*#__PURE__*/ command<[params?: Protocol.Page.ReloadRequest], void>("Page.reload", true)

/**
 * Deprecated, please use removeScriptToEvaluateOnNewDocument instead.
 * @deprecated
 * @experimental
 */
export const removeScriptToEvaluateOnLoad = /*#__PURE__*/ command<
  [params: Protocol.Page.RemoveScriptToEvaluateOnLoadRequest],
  void
>("Page.removeScriptToEvaluateOnLoad", true)

/** Removes given script from the list. */
export const removeScriptToEvaluateOnNewDocument = /*#__PURE__*/ command<
  [params: Protocol.Page.RemoveScriptToEvaluateOnNewDocumentRequest],
  void
>("Page.removeScriptToEvaluateOnNewDocument", true)

/**
 * Acknowledges that a screencast frame has been received by the frontend.
 * @experimental
 */
export const screencastFrameAck = /*#__PURE__*/ command<[params: Protocol.Page.ScreencastFrameAckRequest], void>(
  "Page.screencastFrameAck",
  true
)

/**
 * Searches for given string in resource content.
 * @experimental
 */
export const searchInResource = /*#__PURE__*/ command<
  [params: Protocol.Page.SearchInResourceRequest],
  Protocol.Page.SearchInResourceResponse
>("Page.searchInResource")

/**
 * Enable Chrome's experimental ad filter on all sites.
 * @experimental
 */
export const setAdBlockingEnabled = /*#__PURE__*/ command<[params: Protocol.Page.SetAdBlockingEnabledRequest], void>(
  "Page.setAdBlockingEnabled",
  true
)

/** Enable page Content Security Policy by-passing. */
export const setBypassCSP = /*#__PURE__*/ command<[params: Protocol.Page.SetBypassCSPRequest], void>(
  "Page.setBypassCSP",
  true
)

/**
 * Get Permissions Policy state on given frame.
 * @experimental
 */
export const getPermissionsPolicyState = /*#__PURE__*/ command<
  [params: Protocol.Page.GetPermissionsPolicyStateRequest],
  Protocol.Page.GetPermissionsPolicyStateResponse
>("Page.getPermissionsPolicyState")

/**
 * Get Origin Trials on given frame.
 * @experimental
 */
export const getOriginTrials = /*#__PURE__*/ command<
  [params: Protocol.Page.GetOriginTrialsRequest],
  Protocol.Page.GetOriginTrialsResponse
>("Page.getOriginTrials")

/**
 * Overrides the values of device screen dimensions (window.screen.width, window.screen.height,
 * window.innerWidth, window.innerHeight, and "device-width"/"device-height"-related CSS media
 * query results).
 * @deprecated
 * @experimental
 */
export const setDeviceMetricsOverride = /*#__PURE__*/ command<
  [params: Protocol.Page.SetDeviceMetricsOverrideRequest],
  void
>("Page.setDeviceMetricsOverride", true)

/**
 * Overrides the Device Orientation.
 * @deprecated
 * @experimental
 */
export const setDeviceOrientationOverride = /*#__PURE__*/ command<
  [params: Protocol.Page.SetDeviceOrientationOverrideRequest],
  void
>("Page.setDeviceOrientationOverride", true)

/**
 * Set generic font families.
 * @experimental
 */
export const setFontFamilies = /*#__PURE__*/ command<[params: Protocol.Page.SetFontFamiliesRequest], void>(
  "Page.setFontFamilies",
  true
)

/**
 * Set default font sizes.
 * @experimental
 */
export const setFontSizes = /*#__PURE__*/ command<[params: Protocol.Page.SetFontSizesRequest], void>(
  "Page.setFontSizes",
  true
)

/** Sets given markup as the document's HTML. */
export const setDocumentContent = /*#__PURE__*/ command<[params: Protocol.Page.SetDocumentContentRequest], void>(
  "Page.setDocumentContent",
  true
)

/**
 * Set the behavior when downloading a file.
 * @deprecated
 * @experimental
 */
export const setDownloadBehavior = /*#__PURE__*/ command<[params: Protocol.Page.SetDownloadBehaviorRequest], void>(
  "Page.setDownloadBehavior",
  true
)

/**
 * Overrides the Geolocation Position or Error. Omitting any of the parameters emulates position
 * unavailable.
 * @deprecated
 */
export const setGeolocationOverride = /*#__PURE__*/ command<
  [params?: Protocol.Page.SetGeolocationOverrideRequest],
  void
>("Page.setGeolocationOverride", true)

/** Controls whether page will emit lifecycle events. */
export const setLifecycleEventsEnabled = /*#__PURE__*/ command<
  [params: Protocol.Page.SetLifecycleEventsEnabledRequest],
  void
>("Page.setLifecycleEventsEnabled", true)

/**
 * Toggles mouse event-based touch event emulation.
 * @deprecated
 * @experimental
 */
export const setTouchEmulationEnabled = /*#__PURE__*/ command<
  [params: Protocol.Page.SetTouchEmulationEnabledRequest],
  void
>("Page.setTouchEmulationEnabled", true)

/**
 * Starts sending each frame using the `screencastFrame` event.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 * @experimental
 */
export const startScreencast = /*#__PURE__*/ keptOn<[params?: Protocol.Page.StartScreencastRequest], void>(
  "Page.startScreencast",
  { method: "Page.stopScreencast", params: {} },
  true
)

/**
 * Starts screencast video recording.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 * @experimental
 */
export const startScreenRecording = /*#__PURE__*/ keptOn<
  [params?: Protocol.Page.StartScreenRecordingRequest],
  Protocol.Page.StartScreenRecordingResponse
>("Page.startScreenRecording", { method: "Page.stopScreenRecording", params: {} })

/**
 * Stops screencast video recording.
 * @experimental
 */
export const stopScreenRecording = /*#__PURE__*/ command<[], Protocol.Page.StopScreenRecordingResponse>(
  "Page.stopScreenRecording"
)

/** Force the page stop all navigations and pending resource fetches. */
export const stopLoading = /*#__PURE__*/ command<[], void>("Page.stopLoading", true)

/**
 * Crashes renderer on the IO thread, generates minidumps.
 * @experimental
 */
export const crash = /*#__PURE__*/ command<[], void>("Page.crash", true)

/** Tries to close page, running its beforeunload hooks, if any. */
export const close = /*#__PURE__*/ command<[], void>("Page.close", true)

/**
 * Tries to update the web lifecycle state of the page.
 * It will transition the page to the given state according to:
 * https://github.com/WICG/web-lifecycle/
 * @experimental
 */
export const setWebLifecycleState = /*#__PURE__*/ command<[params: Protocol.Page.SetWebLifecycleStateRequest], void>(
  "Page.setWebLifecycleState",
  true
)

/**
 * Stops sending each frame in the `screencastFrame`.
 * @experimental
 */
export const stopScreencast = /*#__PURE__*/ command<[], void>("Page.stopScreencast", true)

/**
 * Requests backend to produce compilation cache for the specified scripts.
 * `scripts` are appended to the list of scripts for which the cache
 * would be produced. The list may be reset during page navigation.
 * When script with a matching URL is encountered, the cache is optionally
 * produced upon backend discretion, based on internal heuristics.
 * See also: `Page.compilationCacheProduced`.
 * @experimental
 */
export const produceCompilationCache = /*#__PURE__*/ command<
  [params: Protocol.Page.ProduceCompilationCacheRequest],
  void
>("Page.produceCompilationCache", true)

/**
 * Seeds compilation cache for given url. Compilation cache does not survive
 * cross-process navigation.
 * @experimental
 */
export const addCompilationCache = /*#__PURE__*/ command<[params: Protocol.Page.AddCompilationCacheRequest], void>(
  "Page.addCompilationCache",
  true
)

/**
 * Clears seeded compilation cache.
 * @experimental
 */
export const clearCompilationCache = /*#__PURE__*/ command<[], void>("Page.clearCompilationCache", true)

/**
 * Sets the Secure Payment Confirmation transaction mode.
 * https://w3c.github.io/secure-payment-confirmation/#sctn-automation-set-spc-transaction-mode
 * @experimental
 */
export const setSPCTransactionMode = /*#__PURE__*/ command<[params: Protocol.Page.SetSPCTransactionModeRequest], void>(
  "Page.setSPCTransactionMode",
  true
)

/**
 * Extensions for Custom Handlers API:
 * https://html.spec.whatwg.org/multipage/system-state.html#rph-automation
 * @experimental
 */
export const setRPHRegistrationMode = /*#__PURE__*/ command<
  [params: Protocol.Page.SetRPHRegistrationModeRequest],
  void
>("Page.setRPHRegistrationMode", true)

/**
 * Generates a report for testing.
 * @experimental
 */
export const generateTestReport = /*#__PURE__*/ command<[params: Protocol.Page.GenerateTestReportRequest], void>(
  "Page.generateTestReport",
  true
)

/**
 * Pauses page execution. Can be resumed using generic Runtime.runIfWaitingForDebugger.
 * @experimental
 */
export const waitForDebugger = /*#__PURE__*/ command<[], void>("Page.waitForDebugger", true)

/**
 * Intercept file chooser requests and transfer control to protocol clients.
 * When file chooser interception is enabled, native file chooser dialog is not shown.
 * Instead, a protocol event `Page.fileChooserOpened` is emitted.
 */
export const setInterceptFileChooserDialog = /*#__PURE__*/ command<
  [params: Protocol.Page.SetInterceptFileChooserDialogRequest],
  void
>("Page.setInterceptFileChooserDialog", true)

/**
 * Accepts or cancels a file chooser dialog that was intercepted via
 * `Page.setInterceptFileChooserDialog` with `mode: "handle"`. When
 * `action` is `accept` for a directory picker, the follow-up directory
 * confirmation prompt is also accepted. Restricted-directory dialogs and
 * permission requests made later by the page are not affected.
 * @experimental
 */
export const handleFileChooser = /*#__PURE__*/ command<[params: Protocol.Page.HandleFileChooserRequest], void>(
  "Page.handleFileChooser",
  true
)

/**
 * Enable/disable prerendering manually.
 *
 * This command is a short-term solution for https://crbug.com/1440085.
 * See https://docs.google.com/document/d/12HVmFxYj5Jc-eJr5OmWsa2bqTJsbgGLKI6ZIyx0_wpA
 * for more details.
 *
 * TODO(https://crbug.com/1440085): Remove this once Puppeteer supports tab targets.
 * @experimental
 */
export const setPrerenderingAllowed = /*#__PURE__*/ command<
  [params: Protocol.Page.SetPrerenderingAllowedRequest],
  void
>("Page.setPrerenderingAllowed", true)

/**
 * Get the annotated page content for the main frame.
 * This is an experimental command that is subject to change.
 * @experimental
 */
export const getAnnotatedPageContent = /*#__PURE__*/ command<
  [params?: Protocol.Page.GetAnnotatedPageContentRequest],
  Protocol.Page.GetAnnotatedPageContentResponse
>("Page.getAnnotatedPageContent")

/**
 * Configures input visualization on the page.
 * @experimental
 */
export const setInputVisualization = /*#__PURE__*/ command<[params?: Protocol.Page.SetInputVisualizationRequest], void>(
  "Page.setInputVisualization",
  true
)

export const domContentEventFired = /*#__PURE__*/ event<
  "Page.domContentEventFired",
  Protocol.Page.DomContentEventFiredEvent
>("Page.domContentEventFired")

/** Emitted only when `page.interceptFileChooser` is enabled. */
export const fileChooserOpened = /*#__PURE__*/ event<"Page.fileChooserOpened", Protocol.Page.FileChooserOpenedEvent>(
  "Page.fileChooserOpened"
)

/** Fired when frame has been attached to its parent. */
export const frameAttached = /*#__PURE__*/ event<"Page.frameAttached", Protocol.Page.FrameAttachedEvent>(
  "Page.frameAttached"
)

/**
 * Fired when frame no longer has a scheduled navigation.
 * @deprecated
 */
export const frameClearedScheduledNavigation = /*#__PURE__*/ event<
  "Page.frameClearedScheduledNavigation",
  Protocol.Page.FrameClearedScheduledNavigationEvent
>("Page.frameClearedScheduledNavigation")

/** Fired when frame has been detached from its parent. */
export const frameDetached = /*#__PURE__*/ event<"Page.frameDetached", Protocol.Page.FrameDetachedEvent>(
  "Page.frameDetached"
)

/**
 * Fired before frame subtree is detached. Emitted before any frame of the
 * subtree is actually detached.
 * @experimental
 */
export const frameSubtreeWillBeDetached = /*#__PURE__*/ event<
  "Page.frameSubtreeWillBeDetached",
  Protocol.Page.FrameSubtreeWillBeDetachedEvent
>("Page.frameSubtreeWillBeDetached")

/** Fired once navigation of the frame has completed. Frame is now associated with the new loader. */
export const frameNavigated = /*#__PURE__*/ event<"Page.frameNavigated", Protocol.Page.FrameNavigatedEvent>(
  "Page.frameNavigated"
)

/**
 * Fired when opening document to write to.
 * @experimental
 */
export const documentOpened = /*#__PURE__*/ event<"Page.documentOpened", Protocol.Page.DocumentOpenedEvent>(
  "Page.documentOpened"
)

/** @experimental */
export const frameResized = /*#__PURE__*/ event<"Page.frameResized", void>("Page.frameResized")

/**
 * Fired when a navigation starts. This event is fired for both
 * renderer-initiated and browser-initiated navigations. For renderer-initiated
 * navigations, the event is fired after `frameRequestedNavigation`.
 * Navigation may still be cancelled after the event is issued. Multiple events
 * can be fired for a single navigation, for example, when a same-document
 * navigation becomes a cross-document navigation (such as in the case of a
 * frameset).
 * @experimental
 */
export const frameStartedNavigating = /*#__PURE__*/ event<
  "Page.frameStartedNavigating",
  Protocol.Page.FrameStartedNavigatingEvent
>("Page.frameStartedNavigating")

/**
 * Fired when a renderer-initiated navigation is requested.
 * Navigation may still be cancelled after the event is issued.
 * @experimental
 */
export const frameRequestedNavigation = /*#__PURE__*/ event<
  "Page.frameRequestedNavigation",
  Protocol.Page.FrameRequestedNavigationEvent
>("Page.frameRequestedNavigation")

/**
 * Fired when frame schedules a potential navigation.
 * @deprecated
 */
export const frameScheduledNavigation = /*#__PURE__*/ event<
  "Page.frameScheduledNavigation",
  Protocol.Page.FrameScheduledNavigationEvent
>("Page.frameScheduledNavigation")

/**
 * Fired when frame has started loading.
 * @experimental
 */
export const frameStartedLoading = /*#__PURE__*/ event<
  "Page.frameStartedLoading",
  Protocol.Page.FrameStartedLoadingEvent
>("Page.frameStartedLoading")

/**
 * Fired when frame has stopped loading.
 * @experimental
 */
export const frameStoppedLoading = /*#__PURE__*/ event<
  "Page.frameStoppedLoading",
  Protocol.Page.FrameStoppedLoadingEvent
>("Page.frameStoppedLoading")

/**
 * Fired when page is about to start a download.
 * Deprecated. Use Browser.downloadWillBegin instead.
 * @deprecated
 * @experimental
 */
export const downloadWillBegin = /*#__PURE__*/ event<"Page.downloadWillBegin", Protocol.Page.DownloadWillBeginEvent>(
  "Page.downloadWillBegin"
)

/**
 * Fired when download makes progress. Last call has |done| == true.
 * Deprecated. Use Browser.downloadProgress instead.
 * @deprecated
 * @experimental
 */
export const downloadProgress = /*#__PURE__*/ event<"Page.downloadProgress", Protocol.Page.DownloadProgressEvent>(
  "Page.downloadProgress"
)

/** Fired when interstitial page was hidden */
export const interstitialHidden = /*#__PURE__*/ event<"Page.interstitialHidden", void>("Page.interstitialHidden")

/** Fired when interstitial page was shown */
export const interstitialShown = /*#__PURE__*/ event<"Page.interstitialShown", void>("Page.interstitialShown")

/**
 * Fired when a JavaScript initiated dialog (alert, confirm, prompt, or onbeforeunload) has been
 * closed.
 */
export const javascriptDialogClosed = /*#__PURE__*/ event<
  "Page.javascriptDialogClosed",
  Protocol.Page.JavascriptDialogClosedEvent
>("Page.javascriptDialogClosed")

/**
 * Fired when a JavaScript initiated dialog (alert, confirm, prompt, or onbeforeunload) is about to
 * open.
 *
 * Chrome waits for an answer: `Cdp.answer(Page.javascriptDialogOpening, …)`.
 */
export const javascriptDialogOpening = /*#__PURE__*/ question<
  "Page.javascriptDialogOpening",
  Protocol.Page.JavascriptDialogOpeningEvent
>("Page.javascriptDialogOpening")

/**
 * Fired for lifecycle events (navigation, load, paint, etc) in the current
 * target (including local frames).
 */
export const lifecycleEvent = /*#__PURE__*/ event<"Page.lifecycleEvent", Protocol.Page.LifecycleEventEvent>(
  "Page.lifecycleEvent"
)

/**
 * Fired for failed bfcache history navigations if BackForwardCache feature is enabled. Do
 * not assume any ordering with the Page.frameNavigated event. This event is fired only for
 * main-frame history navigation where the document changes (non-same-document navigations),
 * when bfcache navigation fails.
 * @experimental
 */
export const backForwardCacheNotUsed = /*#__PURE__*/ event<
  "Page.backForwardCacheNotUsed",
  Protocol.Page.BackForwardCacheNotUsedEvent
>("Page.backForwardCacheNotUsed")

export const loadEventFired = /*#__PURE__*/ event<"Page.loadEventFired", Protocol.Page.LoadEventFiredEvent>(
  "Page.loadEventFired"
)

/**
 * Fired when same-document navigation happens, e.g. due to history API usage or anchor navigation.
 * @experimental
 */
export const navigatedWithinDocument = /*#__PURE__*/ event<
  "Page.navigatedWithinDocument",
  Protocol.Page.NavigatedWithinDocumentEvent
>("Page.navigatedWithinDocument")

/**
 * Compressed image data requested by the `startScreencast`.
 *
 * Chrome waits for an answer: `Cdp.answer(Page.screencastFrame, …)`.
 * @experimental
 */
export const screencastFrame = /*#__PURE__*/ question<"Page.screencastFrame", Protocol.Page.ScreencastFrameEvent>(
  "Page.screencastFrame"
)

/**
 * Fired when the page with currently enabled screencast was shown or hidden `.
 * @experimental
 */
export const screencastVisibilityChanged = /*#__PURE__*/ event<
  "Page.screencastVisibilityChanged",
  Protocol.Page.ScreencastVisibilityChangedEvent
>("Page.screencastVisibilityChanged")

/**
 * Fired when a new window is going to be opened, via window.open(), link click, form submission,
 * etc.
 */
export const windowOpen = /*#__PURE__*/ event<"Page.windowOpen", Protocol.Page.WindowOpenEvent>("Page.windowOpen")

/**
 * Issued for every compilation cache generated.
 * @experimental
 */
export const compilationCacheProduced = /*#__PURE__*/ event<
  "Page.compilationCacheProduced",
  Protocol.Page.CompilationCacheProducedEvent
>("Page.compilationCacheProduced")
