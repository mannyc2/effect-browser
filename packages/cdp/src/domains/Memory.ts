/**
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command, keptOn } from "../internal/definitions.ts"

/** Retruns current DOM object counters. */
export const getDOMCounters = /*#__PURE__*/ command<[], Protocol.Memory.GetDOMCountersResponse>("Memory.getDOMCounters")

/** Retruns DOM object counters after preparing renderer for leak detection. */
export const getDOMCountersForLeakDetection = /*#__PURE__*/ command<
  [],
  Protocol.Memory.GetDOMCountersForLeakDetectionResponse
>("Memory.getDOMCountersForLeakDetection")

/**
 * Prepares for leak detection by terminating workers, stopping spellcheckers,
 * dropping non-essential internal caches, running garbage collections, etc.
 */
export const prepareForLeakDetection = /*#__PURE__*/ command<[], void>("Memory.prepareForLeakDetection", true)

/** Simulate OomIntervention by purging V8 memory. */
export const forciblyPurgeJavaScriptMemory = /*#__PURE__*/ command<[], void>(
  "Memory.forciblyPurgeJavaScriptMemory",
  true
)

/** Enable/disable suppressing memory pressure notifications in all processes. */
export const setPressureNotificationsSuppressed = /*#__PURE__*/ command<
  [params: Protocol.Memory.SetPressureNotificationsSuppressedRequest],
  void
>("Memory.setPressureNotificationsSuppressed", true)

/** Simulate a memory pressure notification in all processes. */
export const simulatePressureNotification = /*#__PURE__*/ command<
  [params: Protocol.Memory.SimulatePressureNotificationRequest],
  void
>("Memory.simulatePressureNotification", true)

/**
 * Start collecting native memory profile.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const startSampling = /*#__PURE__*/ keptOn<[params?: Protocol.Memory.StartSamplingRequest], void>(
  "Memory.startSampling",
  { method: "Memory.stopSampling", params: {} },
  true
)

/** Stop collecting native memory profile. */
export const stopSampling = /*#__PURE__*/ command<[], void>("Memory.stopSampling", true)

/**
 * Retrieve native memory allocations profile
 * collected since renderer process startup.
 */
export const getAllTimeSamplingProfile = /*#__PURE__*/ command<[], Protocol.Memory.GetAllTimeSamplingProfileResponse>(
  "Memory.getAllTimeSamplingProfile"
)

/**
 * Retrieve native memory allocations profile
 * collected since browser process startup.
 */
export const getBrowserSamplingProfile = /*#__PURE__*/ command<[], Protocol.Memory.GetBrowserSamplingProfileResponse>(
  "Memory.getBrowserSamplingProfile"
)

/**
 * Retrieve native memory allocations profile collected since last
 * `startSampling` call.
 */
export const getSamplingProfile = /*#__PURE__*/ command<[], Protocol.Memory.GetSamplingProfileResponse>(
  "Memory.getSamplingProfile"
)
