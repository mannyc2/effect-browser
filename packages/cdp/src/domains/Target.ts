/**
 * Supports additional targets discovery and allows to attach to them.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 */
import type { Protocol } from "devtools-protocol"
import { command, event, question } from "../internal/definitions.ts"

/** Activates (focuses) the target. */
export const activateTarget = /*#__PURE__*/ command<[params: Protocol.Target.ActivateTargetRequest], void>(
  "Target.activateTarget",
  true
)

/**
 * Starts loading an unloaded tab target without focusing it and returns
 * without waiting for the load to finish. Does nothing if the tab is already
 * loaded, is loading, or crashed.
 * @experimental
 */
export const loadTarget = /*#__PURE__*/ command<[params: Protocol.Target.LoadTargetRequest], void>(
  "Target.loadTarget",
  true
)

/** Attaches to the target with given id. */
export const attachToTarget = /*#__PURE__*/ command<
  [params: Protocol.Target.AttachToTargetRequest],
  Protocol.Target.AttachToTargetResponse
>("Target.attachToTarget")

/**
 * Attaches to the browser target, only uses flat sessionId mode.
 * @experimental
 */
export const attachToBrowserTarget = /*#__PURE__*/ command<[], Protocol.Target.AttachToBrowserTargetResponse>(
  "Target.attachToBrowserTarget"
)

/** Closes the target. If the target is a page that gets closed too. */
export const closeTarget = /*#__PURE__*/ command<
  [params: Protocol.Target.CloseTargetRequest],
  Protocol.Target.CloseTargetResponse
>("Target.closeTarget")

/**
 * Inject object to the target's main frame that provides a communication
 * channel with browser target.
 *
 * Injected object will be available as `window[bindingName]`.
 *
 * The object has the following API:
 * - `binding.send(json)` - a method to send messages over the remote debugging protocol
 * - `binding.onmessage = json => handleMessage(json)` - a callback that will be called for the protocol notifications and command responses.
 * @experimental
 */
export const exposeDevToolsProtocol = /*#__PURE__*/ command<
  [params: Protocol.Target.ExposeDevToolsProtocolRequest],
  void
>("Target.exposeDevToolsProtocol", true)

/**
 * Creates a new empty BrowserContext. Similar to an incognito profile but you can have more than
 * one.
 */
export const createBrowserContext = /*#__PURE__*/ command<
  [params?: Protocol.Target.CreateBrowserContextRequest],
  Protocol.Target.CreateBrowserContextResponse
>("Target.createBrowserContext")

/** Returns all browser contexts created with `Target.createBrowserContext` method. */
export const getBrowserContexts = /*#__PURE__*/ command<[], Protocol.Target.GetBrowserContextsResponse>(
  "Target.getBrowserContexts"
)

/** Creates a new page. */
export const createTarget = /*#__PURE__*/ command<
  [params: Protocol.Target.CreateTargetRequest],
  Protocol.Target.CreateTargetResponse
>("Target.createTarget")

/** Detaches session with given id. */
export const detachFromTarget = /*#__PURE__*/ command<[params?: Protocol.Target.DetachFromTargetRequest], void>(
  "Target.detachFromTarget",
  true
)

/**
 * Deletes a BrowserContext. All the belonging pages will be closed without calling their
 * beforeunload hooks.
 */
export const disposeBrowserContext = /*#__PURE__*/ command<
  [params: Protocol.Target.DisposeBrowserContextRequest],
  void
>("Target.disposeBrowserContext", true)

/**
 * Returns information about a target.
 * @experimental
 */
export const getTargetInfo = /*#__PURE__*/ command<
  [params?: Protocol.Target.GetTargetInfoRequest],
  Protocol.Target.GetTargetInfoResponse
>("Target.getTargetInfo")

/** Retrieves a list of available targets. */
export const getTargets = /*#__PURE__*/ command<
  [params?: Protocol.Target.GetTargetsRequest],
  Protocol.Target.GetTargetsResponse
>("Target.getTargets")

/**
 * Sends protocol message over session with given id.
 * Consider using flat mode instead; see commands attachToTarget, setAutoAttach,
 * and crbug.com/991325.
 * @deprecated
 */
export const sendMessageToTarget = /*#__PURE__*/ command<[params: Protocol.Target.SendMessageToTargetRequest], void>(
  "Target.sendMessageToTarget",
  true
)

/**
 * Controls whether to automatically attach to new targets which are considered
 * to be directly related to this one (for example, iframes or workers).
 * When turned on, attaches to all existing related targets as well. When turned off,
 * automatically detaches from all currently attached targets.
 * This also clears all targets added by `autoAttachRelated` from the list of targets to watch
 * for creation of related targets.
 * You might want to call this recursively for auto-attached targets to attach
 * to all available targets.
 */
export const setAutoAttach = /*#__PURE__*/ command<[params: Protocol.Target.SetAutoAttachRequest], void>(
  "Target.setAutoAttach",
  true
)

/**
 * Adds the specified target to the list of targets that will be monitored for any related target
 * creation (such as child frames, child workers and new versions of service worker) and reported
 * through `attachedToTarget`. The specified target is also auto-attached.
 * This cancels the effect of any previous `setAutoAttach` and is also cancelled by subsequent
 * `setAutoAttach`. Only available at the Browser target.
 * @experimental
 */
export const autoAttachRelated = /*#__PURE__*/ command<[params: Protocol.Target.AutoAttachRelatedRequest], void>(
  "Target.autoAttachRelated",
  true
)

/**
 * Controls whether to discover available targets and notify via
 * `targetCreated/targetInfoChanged/targetDestroyed` events.
 */
export const setDiscoverTargets = /*#__PURE__*/ command<[params: Protocol.Target.SetDiscoverTargetsRequest], void>(
  "Target.setDiscoverTargets",
  true
)

/**
 * Enables target discovery for the specified locations, when `setDiscoverTargets` was set to
 * `true`.
 * @experimental
 */
export const setRemoteLocations = /*#__PURE__*/ command<[params: Protocol.Target.SetRemoteLocationsRequest], void>(
  "Target.setRemoteLocations",
  true
)

/**
 * Gets the targetId of the DevTools page target opened for the given target
 * (if any).
 * @experimental
 */
export const getDevToolsTarget = /*#__PURE__*/ command<
  [params: Protocol.Target.GetDevToolsTargetRequest],
  Protocol.Target.GetDevToolsTargetResponse
>("Target.getDevToolsTarget")

/**
 * Opens a DevTools window for the target.
 * @experimental
 */
export const openDevTools = /*#__PURE__*/ command<
  [params: Protocol.Target.OpenDevToolsRequest],
  Protocol.Target.OpenDevToolsResponse
>("Target.openDevTools")

/**
 * Issued when attached to target because of auto-attach or `attachToTarget` command.
 *
 * Chrome waits for an answer: `Cdp.answer(Target.attachedToTarget, …)`.
 * @experimental
 */
export const attachedToTarget = /*#__PURE__*/ question<
  "Target.attachedToTarget",
  Protocol.Target.AttachedToTargetEvent
>("Target.attachedToTarget")

/**
 * Issued when detached from target for any reason (including `detachFromTarget` command). Can be
 * issued multiple times per target if multiple sessions have been attached to it.
 * @experimental
 */
export const detachedFromTarget = /*#__PURE__*/ event<
  "Target.detachedFromTarget",
  Protocol.Target.DetachedFromTargetEvent
>("Target.detachedFromTarget")

/**
 * Notifies about a new protocol message received from the session (as reported in
 * `attachedToTarget` event).
 */
export const receivedMessageFromTarget = /*#__PURE__*/ event<
  "Target.receivedMessageFromTarget",
  Protocol.Target.ReceivedMessageFromTargetEvent
>("Target.receivedMessageFromTarget")

/** Issued when a possible inspection target is created. */
export const targetCreated = /*#__PURE__*/ event<"Target.targetCreated", Protocol.Target.TargetCreatedEvent>(
  "Target.targetCreated"
)

/** Issued when a target is destroyed. */
export const targetDestroyed = /*#__PURE__*/ event<"Target.targetDestroyed", Protocol.Target.TargetDestroyedEvent>(
  "Target.targetDestroyed"
)

/** Issued when a target has crashed. */
export const targetCrashed = /*#__PURE__*/ event<"Target.targetCrashed", Protocol.Target.TargetCrashedEvent>(
  "Target.targetCrashed"
)

/**
 * Issued when some information about a target has changed. This only happens between
 * `targetCreated` and `targetDestroyed`.
 */
export const targetInfoChanged = /*#__PURE__*/ event<
  "Target.targetInfoChanged",
  Protocol.Target.TargetInfoChangedEvent
>("Target.targetInfoChanged")
