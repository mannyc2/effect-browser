/**
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command, event, keptOn } from "../internal/definitions.ts"

export const deliverPushMessage = /*#__PURE__*/ command<
  [params: Protocol.ServiceWorker.DeliverPushMessageRequest],
  void
>("ServiceWorker.deliverPushMessage", true)

export const disable = /*#__PURE__*/ command<[], void>("ServiceWorker.disable", true)

export const dispatchSyncEvent = /*#__PURE__*/ command<[params: Protocol.ServiceWorker.DispatchSyncEventRequest], void>(
  "ServiceWorker.dispatchSyncEvent",
  true
)

export const dispatchPeriodicSyncEvent = /*#__PURE__*/ command<
  [params: Protocol.ServiceWorker.DispatchPeriodicSyncEventRequest],
  void
>("ServiceWorker.dispatchPeriodicSyncEvent", true)

/** It stays on until the scope closes, or longer if another part of the program has it on too. */
export const enable = /*#__PURE__*/ keptOn<[], void>("ServiceWorker.enable", {
  method: "ServiceWorker.disable",
  params: {}
}, true)

export const setForceUpdateOnPageLoad = /*#__PURE__*/ command<
  [params: Protocol.ServiceWorker.SetForceUpdateOnPageLoadRequest],
  void
>("ServiceWorker.setForceUpdateOnPageLoad", true)

export const skipWaiting = /*#__PURE__*/ command<[params: Protocol.ServiceWorker.SkipWaitingRequest], void>(
  "ServiceWorker.skipWaiting",
  true
)

export const startWorker = /*#__PURE__*/ command<[params: Protocol.ServiceWorker.StartWorkerRequest], void>(
  "ServiceWorker.startWorker",
  true
)

export const stopAllWorkers = /*#__PURE__*/ command<[], void>("ServiceWorker.stopAllWorkers", true)

export const stopWorker = /*#__PURE__*/ command<[params: Protocol.ServiceWorker.StopWorkerRequest], void>(
  "ServiceWorker.stopWorker",
  true
)

export const unregister = /*#__PURE__*/ command<[params: Protocol.ServiceWorker.UnregisterRequest], void>(
  "ServiceWorker.unregister",
  true
)

export const updateRegistration = /*#__PURE__*/ command<
  [params: Protocol.ServiceWorker.UpdateRegistrationRequest],
  void
>("ServiceWorker.updateRegistration", true)

export const workerErrorReported = /*#__PURE__*/ event<
  "ServiceWorker.workerErrorReported",
  Protocol.ServiceWorker.WorkerErrorReportedEvent
>("ServiceWorker.workerErrorReported")

export const workerRegistrationUpdated = /*#__PURE__*/ event<
  "ServiceWorker.workerRegistrationUpdated",
  Protocol.ServiceWorker.WorkerRegistrationUpdatedEvent
>("ServiceWorker.workerRegistrationUpdated")

export const workerVersionUpdated = /*#__PURE__*/ event<
  "ServiceWorker.workerVersionUpdated",
  Protocol.ServiceWorker.WorkerVersionUpdatedEvent
>("ServiceWorker.workerVersionUpdated")
