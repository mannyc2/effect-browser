/**
 * Network domain allows tracking network activities of the page. It exposes information about http,
 * file, data and other requests and responses, their headers, bodies, timing, etc.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 */
import type { Protocol } from "devtools-protocol"
import { command, event, keptOn } from "../internal/definitions.ts"

/**
 * Tells whether clearing browser cache is supported.
 * @deprecated
 */
export const canClearBrowserCache = /*#__PURE__*/ command<[], Protocol.Network.CanClearBrowserCacheResponse>(
  "Network.canClearBrowserCache"
)

/**
 * Tells whether clearing browser cookies is supported.
 * @deprecated
 */
export const canClearBrowserCookies = /*#__PURE__*/ command<[], Protocol.Network.CanClearBrowserCookiesResponse>(
  "Network.canClearBrowserCookies"
)

/**
 * Tells whether emulation of network conditions is supported.
 * @deprecated
 */
export const canEmulateNetworkConditions = /*#__PURE__*/ command<
  [],
  Protocol.Network.CanEmulateNetworkConditionsResponse
>("Network.canEmulateNetworkConditions")

/** Clears browser cache. */
export const clearBrowserCache = /*#__PURE__*/ command<[], void>("Network.clearBrowserCache", true)

/** Clears browser cookies. */
export const clearBrowserCookies = /*#__PURE__*/ command<[], void>("Network.clearBrowserCookies", true)

/** Deletes browser cookies with matching name and url or domain/path/partitionKey pair. */
export const deleteCookies = /*#__PURE__*/ command<[params: Protocol.Network.DeleteCookiesRequest], void>(
  "Network.deleteCookies",
  true
)

/** Disables network tracking, prevents network events from being sent to the client. */
export const disable = /*#__PURE__*/ command<[], void>("Network.disable", true)

/**
 * Activates emulation of network conditions. This command is deprecated in favor of the emulateNetworkConditionsByRule
 * and overrideNetworkState commands, which can be used together to the same effect.
 * @deprecated
 */
export const emulateNetworkConditions = /*#__PURE__*/ command<
  [params: Protocol.Network.EmulateNetworkConditionsRequest],
  void
>("Network.emulateNetworkConditions", true)

/**
 * Activates emulation of network conditions for individual requests using URL match patterns. Unlike the deprecated
 * Network.emulateNetworkConditions this method does not affect `navigator` state. Use Network.overrideNetworkState to
 * explicitly modify `navigator` behavior.
 * @experimental
 */
export const emulateNetworkConditionsByRule = /*#__PURE__*/ command<
  [params: Protocol.Network.EmulateNetworkConditionsByRuleRequest],
  Protocol.Network.EmulateNetworkConditionsByRuleResponse
>("Network.emulateNetworkConditionsByRule")

/**
 * Override the state of navigator.onLine and navigator.connection.
 * @experimental
 */
export const overrideNetworkState = /*#__PURE__*/ command<[params: Protocol.Network.OverrideNetworkStateRequest], void>(
  "Network.overrideNetworkState",
  true
)

/**
 * Enables network tracking, network events will now be delivered to the client.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const enable = /*#__PURE__*/ keptOn<[params?: Protocol.Network.EnableRequest], void>("Network.enable", {
  method: "Network.disable",
  params: {}
}, true)

/**
 * Configures storing response bodies outside of renderer, so that these survive
 * a cross-process navigation.
 * If maxTotalBufferSize is not set, durable messages are disabled.
 * @experimental
 */
export const configureDurableMessages = /*#__PURE__*/ command<
  [params?: Protocol.Network.ConfigureDurableMessagesRequest],
  void
>("Network.configureDurableMessages", true)

/**
 * Returns all browser cookies. Depending on the backend support, will return detailed cookie
 * information in the `cookies` field.
 * Deprecated. Use Storage.getCookies instead.
 * @deprecated
 */
export const getAllCookies = /*#__PURE__*/ command<[], Protocol.Network.GetAllCookiesResponse>("Network.getAllCookies")

/**
 * Returns the DER-encoded certificate.
 * @experimental
 */
export const getCertificate = /*#__PURE__*/ command<
  [params: Protocol.Network.GetCertificateRequest],
  Protocol.Network.GetCertificateResponse
>("Network.getCertificate")

/**
 * Returns all browser cookies for the current URL. Depending on the backend support, will return
 * detailed cookie information in the `cookies` field.
 */
export const getCookies = /*#__PURE__*/ command<
  [params?: Protocol.Network.GetCookiesRequest],
  Protocol.Network.GetCookiesResponse
>("Network.getCookies")

/** Returns content served for the given request. */
export const getResponseBody = /*#__PURE__*/ command<
  [params: Protocol.Network.GetResponseBodyRequest],
  Protocol.Network.GetResponseBodyResponse
>("Network.getResponseBody")

/** Returns post data sent with the request. Returns an error when no data was sent with the request. */
export const getRequestPostData = /*#__PURE__*/ command<
  [params: Protocol.Network.GetRequestPostDataRequest],
  Protocol.Network.GetRequestPostDataResponse
>("Network.getRequestPostData")

/**
 * This method sends a new XMLHttpRequest which is identical to the original one. The following
 * parameters should be identical: method, url, async, request body, extra headers, withCredentials
 * attribute, user, password.
 * @experimental
 */
export const replayXHR = /*#__PURE__*/ command<[params: Protocol.Network.ReplayXHRRequest], void>(
  "Network.replayXHR",
  true
)

/**
 * Searches for given string in response content.
 * @experimental
 */
export const searchInResponseBody = /*#__PURE__*/ command<
  [params: Protocol.Network.SearchInResponseBodyRequest],
  Protocol.Network.SearchInResponseBodyResponse
>("Network.searchInResponseBody")

/**
 * Blocks URLs from loading.
 * @experimental
 */
export const setBlockedURLs = /*#__PURE__*/ command<[params?: Protocol.Network.SetBlockedURLsRequest], void>(
  "Network.setBlockedURLs",
  true
)

/** Toggles ignoring of service worker for each request. */
export const setBypassServiceWorker = /*#__PURE__*/ command<
  [params: Protocol.Network.SetBypassServiceWorkerRequest],
  void
>("Network.setBypassServiceWorker", true)

/** Toggles ignoring cache for each request. If `true`, cache will not be used. */
export const setCacheDisabled = /*#__PURE__*/ command<[params: Protocol.Network.SetCacheDisabledRequest], void>(
  "Network.setCacheDisabled",
  true
)

/** Sets a cookie with the given cookie data; may overwrite equivalent cookies if they exist. */
export const setCookie = /*#__PURE__*/ command<
  [params: Protocol.Network.SetCookieRequest],
  Protocol.Network.SetCookieResponse
>("Network.setCookie")

/** Sets given cookies. */
export const setCookies = /*#__PURE__*/ command<[params: Protocol.Network.SetCookiesRequest], void>(
  "Network.setCookies",
  true
)

/** Specifies whether to always send extra HTTP headers with the requests from this page. */
export const setExtraHTTPHeaders = /*#__PURE__*/ command<[params: Protocol.Network.SetExtraHTTPHeadersRequest], void>(
  "Network.setExtraHTTPHeaders",
  true
)

/**
 * Specifies whether to attach a page script stack id in requests
 * @experimental
 */
export const setAttachDebugStack = /*#__PURE__*/ command<[params: Protocol.Network.SetAttachDebugStackRequest], void>(
  "Network.setAttachDebugStack",
  true
)

/** Allows overriding user agent with the given string. */
export const setUserAgentOverride = /*#__PURE__*/ command<[params: Protocol.Network.SetUserAgentOverrideRequest], void>(
  "Network.setUserAgentOverride",
  true
)

/**
 * Enables streaming of the response for the given requestId.
 * If enabled, the dataReceived event contains the data that was received during streaming.
 * @experimental
 */
export const streamResourceContent = /*#__PURE__*/ command<
  [params: Protocol.Network.StreamResourceContentRequest],
  Protocol.Network.StreamResourceContentResponse
>("Network.streamResourceContent")

/**
 * Returns information about the COEP/COOP isolation status.
 * @experimental
 */
export const getSecurityIsolationStatus = /*#__PURE__*/ command<
  [params?: Protocol.Network.GetSecurityIsolationStatusRequest],
  Protocol.Network.GetSecurityIsolationStatusResponse
>("Network.getSecurityIsolationStatus")

/**
 * Enables tracking for the Reporting API, events generated by the Reporting API will now be delivered to the client.
 * Enabling triggers 'reportingApiReportAdded' for all existing reports.
 * @experimental
 */
export const enableReportingApi = /*#__PURE__*/ command<[params: Protocol.Network.EnableReportingApiRequest], void>(
  "Network.enableReportingApi",
  true
)

/**
 * Sets up tracking device bound sessions and fetching of initial set of sessions.
 * @experimental
 */
export const enableDeviceBoundSessions = /*#__PURE__*/ command<
  [params: Protocol.Network.EnableDeviceBoundSessionsRequest],
  void
>("Network.enableDeviceBoundSessions", true)

/**
 * Deletes a device bound session.
 * @experimental
 */
export const deleteDeviceBoundSession = /*#__PURE__*/ command<
  [params: Protocol.Network.DeleteDeviceBoundSessionRequest],
  void
>("Network.deleteDeviceBoundSession", true)

/**
 * Fetches the schemeful site for a specific origin.
 * @experimental
 */
export const fetchSchemefulSite = /*#__PURE__*/ command<
  [params: Protocol.Network.FetchSchemefulSiteRequest],
  Protocol.Network.FetchSchemefulSiteResponse
>("Network.fetchSchemefulSite")

/**
 * Fetches the resource and returns the content.
 * @experimental
 */
export const loadNetworkResource = /*#__PURE__*/ command<
  [params: Protocol.Network.LoadNetworkResourceRequest],
  Protocol.Network.LoadNetworkResourceResponse
>("Network.loadNetworkResource")

/**
 * Sets Controls for third-party cookie access
 * Page reload is required before the new cookie behavior will be observed
 * @experimental
 */
export const setCookieControls = /*#__PURE__*/ command<[params: Protocol.Network.SetCookieControlsRequest], void>(
  "Network.setCookieControls",
  true
)

/** Fired when data chunk was received over the network. */
export const dataReceived = /*#__PURE__*/ event<"Network.dataReceived", Protocol.Network.DataReceivedEvent>(
  "Network.dataReceived"
)

/** Fired when EventSource message is received. */
export const eventSourceMessageReceived = /*#__PURE__*/ event<
  "Network.eventSourceMessageReceived",
  Protocol.Network.EventSourceMessageReceivedEvent
>("Network.eventSourceMessageReceived")

/** Fired when HTTP request has failed to load. */
export const loadingFailed = /*#__PURE__*/ event<"Network.loadingFailed", Protocol.Network.LoadingFailedEvent>(
  "Network.loadingFailed"
)

/** Fired when HTTP request has finished loading. */
export const loadingFinished = /*#__PURE__*/ event<"Network.loadingFinished", Protocol.Network.LoadingFinishedEvent>(
  "Network.loadingFinished"
)

/** Fired if request ended up loading from cache. */
export const requestServedFromCache = /*#__PURE__*/ event<
  "Network.requestServedFromCache",
  Protocol.Network.RequestServedFromCacheEvent
>("Network.requestServedFromCache")

/** Fired when page is about to send HTTP request. */
export const requestWillBeSent = /*#__PURE__*/ event<
  "Network.requestWillBeSent",
  Protocol.Network.RequestWillBeSentEvent
>("Network.requestWillBeSent")

/**
 * Fired when resource loading priority is changed
 * @experimental
 */
export const resourceChangedPriority = /*#__PURE__*/ event<
  "Network.resourceChangedPriority",
  Protocol.Network.ResourceChangedPriorityEvent
>("Network.resourceChangedPriority")

/**
 * Fired when a signed exchange was received over the network
 * @experimental
 */
export const signedExchangeReceived = /*#__PURE__*/ event<
  "Network.signedExchangeReceived",
  Protocol.Network.SignedExchangeReceivedEvent
>("Network.signedExchangeReceived")

/** Fired when HTTP response is available. */
export const responseReceived = /*#__PURE__*/ event<"Network.responseReceived", Protocol.Network.ResponseReceivedEvent>(
  "Network.responseReceived"
)

/** Fired when WebSocket is closed. */
export const webSocketClosed = /*#__PURE__*/ event<"Network.webSocketClosed", Protocol.Network.WebSocketClosedEvent>(
  "Network.webSocketClosed"
)

/** Fired upon WebSocket creation. */
export const webSocketCreated = /*#__PURE__*/ event<"Network.webSocketCreated", Protocol.Network.WebSocketCreatedEvent>(
  "Network.webSocketCreated"
)

/** Fired when WebSocket message error occurs. */
export const webSocketFrameError = /*#__PURE__*/ event<
  "Network.webSocketFrameError",
  Protocol.Network.WebSocketFrameErrorEvent
>("Network.webSocketFrameError")

/** Fired when WebSocket message is received. */
export const webSocketFrameReceived = /*#__PURE__*/ event<
  "Network.webSocketFrameReceived",
  Protocol.Network.WebSocketFrameReceivedEvent
>("Network.webSocketFrameReceived")

/** Fired when WebSocket message is sent. */
export const webSocketFrameSent = /*#__PURE__*/ event<
  "Network.webSocketFrameSent",
  Protocol.Network.WebSocketFrameSentEvent
>("Network.webSocketFrameSent")

/** Fired when WebSocket handshake response becomes available. */
export const webSocketHandshakeResponseReceived = /*#__PURE__*/ event<
  "Network.webSocketHandshakeResponseReceived",
  Protocol.Network.WebSocketHandshakeResponseReceivedEvent
>("Network.webSocketHandshakeResponseReceived")

/** Fired when WebSocket is about to initiate handshake. */
export const webSocketWillSendHandshakeRequest = /*#__PURE__*/ event<
  "Network.webSocketWillSendHandshakeRequest",
  Protocol.Network.WebSocketWillSendHandshakeRequestEvent
>("Network.webSocketWillSendHandshakeRequest")

/** Fired upon WebTransport creation. */
export const webTransportCreated = /*#__PURE__*/ event<
  "Network.webTransportCreated",
  Protocol.Network.WebTransportCreatedEvent
>("Network.webTransportCreated")

/** Fired when WebTransport handshake is finished. */
export const webTransportConnectionEstablished = /*#__PURE__*/ event<
  "Network.webTransportConnectionEstablished",
  Protocol.Network.WebTransportConnectionEstablishedEvent
>("Network.webTransportConnectionEstablished")

/** Fired when WebTransport is disposed. */
export const webTransportClosed = /*#__PURE__*/ event<
  "Network.webTransportClosed",
  Protocol.Network.WebTransportClosedEvent
>("Network.webTransportClosed")

/**
 * Fired upon direct_socket.TCPSocket creation.
 * @experimental
 */
export const directTCPSocketCreated = /*#__PURE__*/ event<
  "Network.directTCPSocketCreated",
  Protocol.Network.DirectTCPSocketCreatedEvent
>("Network.directTCPSocketCreated")

/**
 * Fired when direct_socket.TCPSocket connection is opened.
 * @experimental
 */
export const directTCPSocketOpened = /*#__PURE__*/ event<
  "Network.directTCPSocketOpened",
  Protocol.Network.DirectTCPSocketOpenedEvent
>("Network.directTCPSocketOpened")

/**
 * Fired when direct_socket.TCPSocket is aborted.
 * @experimental
 */
export const directTCPSocketAborted = /*#__PURE__*/ event<
  "Network.directTCPSocketAborted",
  Protocol.Network.DirectTCPSocketAbortedEvent
>("Network.directTCPSocketAborted")

/**
 * Fired when direct_socket.TCPSocket is closed.
 * @experimental
 */
export const directTCPSocketClosed = /*#__PURE__*/ event<
  "Network.directTCPSocketClosed",
  Protocol.Network.DirectTCPSocketClosedEvent
>("Network.directTCPSocketClosed")

/**
 * Fired when data is sent to tcp direct socket stream.
 * @experimental
 */
export const directTCPSocketChunkSent = /*#__PURE__*/ event<
  "Network.directTCPSocketChunkSent",
  Protocol.Network.DirectTCPSocketChunkSentEvent
>("Network.directTCPSocketChunkSent")

/**
 * Fired when data is received from tcp direct socket stream.
 * @experimental
 */
export const directTCPSocketChunkReceived = /*#__PURE__*/ event<
  "Network.directTCPSocketChunkReceived",
  Protocol.Network.DirectTCPSocketChunkReceivedEvent
>("Network.directTCPSocketChunkReceived")

/** @experimental */
export const directUDPSocketJoinedMulticastGroup = /*#__PURE__*/ event<
  "Network.directUDPSocketJoinedMulticastGroup",
  Protocol.Network.DirectUDPSocketJoinedMulticastGroupEvent
>("Network.directUDPSocketJoinedMulticastGroup")

/** @experimental */
export const directUDPSocketLeftMulticastGroup = /*#__PURE__*/ event<
  "Network.directUDPSocketLeftMulticastGroup",
  Protocol.Network.DirectUDPSocketLeftMulticastGroupEvent
>("Network.directUDPSocketLeftMulticastGroup")

/**
 * Fired upon direct_socket.UDPSocket creation.
 * @experimental
 */
export const directUDPSocketCreated = /*#__PURE__*/ event<
  "Network.directUDPSocketCreated",
  Protocol.Network.DirectUDPSocketCreatedEvent
>("Network.directUDPSocketCreated")

/**
 * Fired when direct_socket.UDPSocket connection is opened.
 * @experimental
 */
export const directUDPSocketOpened = /*#__PURE__*/ event<
  "Network.directUDPSocketOpened",
  Protocol.Network.DirectUDPSocketOpenedEvent
>("Network.directUDPSocketOpened")

/**
 * Fired when direct_socket.UDPSocket is aborted.
 * @experimental
 */
export const directUDPSocketAborted = /*#__PURE__*/ event<
  "Network.directUDPSocketAborted",
  Protocol.Network.DirectUDPSocketAbortedEvent
>("Network.directUDPSocketAborted")

/**
 * Fired when direct_socket.UDPSocket is closed.
 * @experimental
 */
export const directUDPSocketClosed = /*#__PURE__*/ event<
  "Network.directUDPSocketClosed",
  Protocol.Network.DirectUDPSocketClosedEvent
>("Network.directUDPSocketClosed")

/**
 * Fired when message is sent to udp direct socket stream.
 * @experimental
 */
export const directUDPSocketChunkSent = /*#__PURE__*/ event<
  "Network.directUDPSocketChunkSent",
  Protocol.Network.DirectUDPSocketChunkSentEvent
>("Network.directUDPSocketChunkSent")

/**
 * Fired when message is received from udp direct socket stream.
 * @experimental
 */
export const directUDPSocketChunkReceived = /*#__PURE__*/ event<
  "Network.directUDPSocketChunkReceived",
  Protocol.Network.DirectUDPSocketChunkReceivedEvent
>("Network.directUDPSocketChunkReceived")

/**
 * Fired when additional information about a requestWillBeSent event is available from the
 * network stack. Not every requestWillBeSent event will have an additional
 * requestWillBeSentExtraInfo fired for it, and there is no guarantee whether requestWillBeSent
 * or requestWillBeSentExtraInfo will be fired first for the same request.
 * @experimental
 */
export const requestWillBeSentExtraInfo = /*#__PURE__*/ event<
  "Network.requestWillBeSentExtraInfo",
  Protocol.Network.RequestWillBeSentExtraInfoEvent
>("Network.requestWillBeSentExtraInfo")

/**
 * Fired when additional information about a responseReceived event is available from the network
 * stack. Not every responseReceived event will have an additional responseReceivedExtraInfo for
 * it, and responseReceivedExtraInfo may be fired before or after responseReceived.
 * @experimental
 */
export const responseReceivedExtraInfo = /*#__PURE__*/ event<
  "Network.responseReceivedExtraInfo",
  Protocol.Network.ResponseReceivedExtraInfoEvent
>("Network.responseReceivedExtraInfo")

/**
 * Fired when 103 Early Hints headers is received in addition to the common response.
 * Not every responseReceived event will have an responseReceivedEarlyHints fired.
 * Only one responseReceivedEarlyHints may be fired for eached responseReceived event.
 * @experimental
 */
export const responseReceivedEarlyHints = /*#__PURE__*/ event<
  "Network.responseReceivedEarlyHints",
  Protocol.Network.ResponseReceivedEarlyHintsEvent
>("Network.responseReceivedEarlyHints")

/**
 * Fired exactly once for each Trust Token operation. Depending on
 * the type of the operation and whether the operation succeeded or
 * failed, the event is fired before the corresponding request was sent
 * or after the response was received.
 * @experimental
 */
export const trustTokenOperationDone = /*#__PURE__*/ event<
  "Network.trustTokenOperationDone",
  Protocol.Network.TrustTokenOperationDoneEvent
>("Network.trustTokenOperationDone")

/**
 * Fired once security policy has been updated.
 * @experimental
 */
export const policyUpdated = /*#__PURE__*/ event<"Network.policyUpdated", void>("Network.policyUpdated")

/**
 * Is sent whenever a new report is added.
 * And after 'enableReportingApi' for all existing reports.
 * @experimental
 */
export const reportingApiReportAdded = /*#__PURE__*/ event<
  "Network.reportingApiReportAdded",
  Protocol.Network.ReportingApiReportAddedEvent
>("Network.reportingApiReportAdded")

/** @experimental */
export const reportingApiReportUpdated = /*#__PURE__*/ event<
  "Network.reportingApiReportUpdated",
  Protocol.Network.ReportingApiReportUpdatedEvent
>("Network.reportingApiReportUpdated")

/** @experimental */
export const reportingApiEndpointsChangedForOrigin = /*#__PURE__*/ event<
  "Network.reportingApiEndpointsChangedForOrigin",
  Protocol.Network.ReportingApiEndpointsChangedForOriginEvent
>("Network.reportingApiEndpointsChangedForOrigin")

/**
 * Triggered when the initial set of device bound sessions is added.
 * @experimental
 */
export const deviceBoundSessionsAdded = /*#__PURE__*/ event<
  "Network.deviceBoundSessionsAdded",
  Protocol.Network.DeviceBoundSessionsAddedEvent
>("Network.deviceBoundSessionsAdded")

/**
 * Triggered when a device bound session event occurs.
 * @experimental
 */
export const deviceBoundSessionEventOccurred = /*#__PURE__*/ event<
  "Network.deviceBoundSessionEventOccurred",
  Protocol.Network.DeviceBoundSessionEventOccurredEvent
>("Network.deviceBoundSessionEventOccurred")
