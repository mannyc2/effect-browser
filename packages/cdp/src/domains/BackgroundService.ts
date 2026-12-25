/**
 * Defines events for background web platform features.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command, event } from "../internal/definitions.ts"

/** Enables event updates for the service. */
export const startObserving = /*#__PURE__*/ command<[params: Protocol.BackgroundService.StartObservingRequest], void>(
  "BackgroundService.startObserving",
  true
)

/** Disables event updates for the service. */
export const stopObserving = /*#__PURE__*/ command<[params: Protocol.BackgroundService.StopObservingRequest], void>(
  "BackgroundService.stopObserving",
  true
)

/** Set the recording state for the service. */
export const setRecording = /*#__PURE__*/ command<[params: Protocol.BackgroundService.SetRecordingRequest], void>(
  "BackgroundService.setRecording",
  true
)

/** Clears all stored data for the service. */
export const clearEvents = /*#__PURE__*/ command<[params: Protocol.BackgroundService.ClearEventsRequest], void>(
  "BackgroundService.clearEvents",
  true
)

/** Called when the recording state for the service has been updated. */
export const recordingStateChanged = /*#__PURE__*/ event<
  "BackgroundService.recordingStateChanged",
  Protocol.BackgroundService.RecordingStateChangedEvent
>("BackgroundService.recordingStateChanged")

/**
 * Called with all existing backgroundServiceEvents when enabled, and all new
 * events afterwards if enabled and recording.
 */
export const backgroundServiceEventReceived = /*#__PURE__*/ event<
  "BackgroundService.backgroundServiceEventReceived",
  Protocol.BackgroundService.BackgroundServiceEventReceivedEvent
>("BackgroundService.backgroundServiceEventReceived")
