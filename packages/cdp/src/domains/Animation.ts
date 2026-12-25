/**
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command, event, keptOn } from "../internal/definitions.ts"

/** Disables animation domain notifications. */
export const disable = /*#__PURE__*/ command<[], void>("Animation.disable", true)

/**
 * Enables animation domain notifications.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const enable = /*#__PURE__*/ keptOn<[], void>(
  "Animation.enable",
  { method: "Animation.disable", params: {} },
  true
)

/** Returns the current time of the an animation. */
export const getCurrentTime = /*#__PURE__*/ command<
  [params: Protocol.Animation.GetCurrentTimeRequest],
  Protocol.Animation.GetCurrentTimeResponse
>("Animation.getCurrentTime")

/** Gets the playback rate of the document timeline. */
export const getPlaybackRate = /*#__PURE__*/ command<[], Protocol.Animation.GetPlaybackRateResponse>(
  "Animation.getPlaybackRate"
)

/** Releases a set of animations to no longer be manipulated. */
export const releaseAnimations = /*#__PURE__*/ command<[params: Protocol.Animation.ReleaseAnimationsRequest], void>(
  "Animation.releaseAnimations",
  true
)

/** Gets the remote object of the Animation. */
export const resolveAnimation = /*#__PURE__*/ command<
  [params: Protocol.Animation.ResolveAnimationRequest],
  Protocol.Animation.ResolveAnimationResponse
>("Animation.resolveAnimation")

/** Seek a set of animations to a particular time within each animation. */
export const seekAnimations = /*#__PURE__*/ command<[params: Protocol.Animation.SeekAnimationsRequest], void>(
  "Animation.seekAnimations",
  true
)

/** Sets the paused state of a set of animations. */
export const setPaused = /*#__PURE__*/ command<[params: Protocol.Animation.SetPausedRequest], void>(
  "Animation.setPaused",
  true
)

/** Sets the playback rate of the document timeline. */
export const setPlaybackRate = /*#__PURE__*/ command<[params: Protocol.Animation.SetPlaybackRateRequest], void>(
  "Animation.setPlaybackRate",
  true
)

/** Sets the timing of an animation node. */
export const setTiming = /*#__PURE__*/ command<[params: Protocol.Animation.SetTimingRequest], void>(
  "Animation.setTiming",
  true
)

/** Event for when an animation has been cancelled. */
export const animationCanceled = /*#__PURE__*/ event<
  "Animation.animationCanceled",
  Protocol.Animation.AnimationCanceledEvent
>("Animation.animationCanceled")

/** Event for each animation that has been created. */
export const animationCreated = /*#__PURE__*/ event<
  "Animation.animationCreated",
  Protocol.Animation.AnimationCreatedEvent
>("Animation.animationCreated")

/** Event for animation that has been started. */
export const animationStarted = /*#__PURE__*/ event<
  "Animation.animationStarted",
  Protocol.Animation.AnimationStartedEvent
>("Animation.animationStarted")

/** Event for animation that has been updated. */
export const animationUpdated = /*#__PURE__*/ event<
  "Animation.animationUpdated",
  Protocol.Animation.AnimationUpdatedEvent
>("Animation.animationUpdated")
