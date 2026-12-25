/**
 * This domain allows inspection of Web Audio API.
 * https://webaudio.github.io/web-audio-api/
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command, event, keptOn } from "../internal/definitions.ts"

/**
 * Enables the WebAudio domain and starts sending context lifetime events.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const enable = /*#__PURE__*/ keptOn<[], void>(
  "WebAudio.enable",
  { method: "WebAudio.disable", params: {} },
  true
)

/** Disables the WebAudio domain. */
export const disable = /*#__PURE__*/ command<[], void>("WebAudio.disable", true)

/** Fetch the realtime data from the registered contexts. */
export const getRealtimeData = /*#__PURE__*/ command<
  [params: Protocol.WebAudio.GetRealtimeDataRequest],
  Protocol.WebAudio.GetRealtimeDataResponse
>("WebAudio.getRealtimeData")

/** Notifies that a new BaseAudioContext has been created. */
export const contextCreated = /*#__PURE__*/ event<"WebAudio.contextCreated", Protocol.WebAudio.ContextCreatedEvent>(
  "WebAudio.contextCreated"
)

/** Notifies that an existing BaseAudioContext will be destroyed. */
export const contextWillBeDestroyed = /*#__PURE__*/ event<
  "WebAudio.contextWillBeDestroyed",
  Protocol.WebAudio.ContextWillBeDestroyedEvent
>("WebAudio.contextWillBeDestroyed")

/** Notifies that existing BaseAudioContext has changed some properties (id stays the same).. */
export const contextChanged = /*#__PURE__*/ event<"WebAudio.contextChanged", Protocol.WebAudio.ContextChangedEvent>(
  "WebAudio.contextChanged"
)

/** Notifies that the construction of an AudioListener has finished. */
export const audioListenerCreated = /*#__PURE__*/ event<
  "WebAudio.audioListenerCreated",
  Protocol.WebAudio.AudioListenerCreatedEvent
>("WebAudio.audioListenerCreated")

/** Notifies that a new AudioListener has been created. */
export const audioListenerWillBeDestroyed = /*#__PURE__*/ event<
  "WebAudio.audioListenerWillBeDestroyed",
  Protocol.WebAudio.AudioListenerWillBeDestroyedEvent
>("WebAudio.audioListenerWillBeDestroyed")

/** Notifies that a new AudioNode has been created. */
export const audioNodeCreated = /*#__PURE__*/ event<
  "WebAudio.audioNodeCreated",
  Protocol.WebAudio.AudioNodeCreatedEvent
>("WebAudio.audioNodeCreated")

/** Notifies that an existing AudioNode has been destroyed. */
export const audioNodeWillBeDestroyed = /*#__PURE__*/ event<
  "WebAudio.audioNodeWillBeDestroyed",
  Protocol.WebAudio.AudioNodeWillBeDestroyedEvent
>("WebAudio.audioNodeWillBeDestroyed")

/** Notifies that a new AudioParam has been created. */
export const audioParamCreated = /*#__PURE__*/ event<
  "WebAudio.audioParamCreated",
  Protocol.WebAudio.AudioParamCreatedEvent
>("WebAudio.audioParamCreated")

/** Notifies that an existing AudioParam has been destroyed. */
export const audioParamWillBeDestroyed = /*#__PURE__*/ event<
  "WebAudio.audioParamWillBeDestroyed",
  Protocol.WebAudio.AudioParamWillBeDestroyedEvent
>("WebAudio.audioParamWillBeDestroyed")

/** Notifies that two AudioNodes are connected. */
export const nodesConnected = /*#__PURE__*/ event<"WebAudio.nodesConnected", Protocol.WebAudio.NodesConnectedEvent>(
  "WebAudio.nodesConnected"
)

/** Notifies that AudioNodes are disconnected. The destination can be null, and it means all the outgoing connections from the source are disconnected. */
export const nodesDisconnected = /*#__PURE__*/ event<
  "WebAudio.nodesDisconnected",
  Protocol.WebAudio.NodesDisconnectedEvent
>("WebAudio.nodesDisconnected")

/** Notifies that an AudioNode is connected to an AudioParam. */
export const nodeParamConnected = /*#__PURE__*/ event<
  "WebAudio.nodeParamConnected",
  Protocol.WebAudio.NodeParamConnectedEvent
>("WebAudio.nodeParamConnected")

/** Notifies that an AudioNode is disconnected to an AudioParam. */
export const nodeParamDisconnected = /*#__PURE__*/ event<
  "WebAudio.nodeParamDisconnected",
  Protocol.WebAudio.NodeParamDisconnectedEvent
>("WebAudio.nodeParamDisconnected")
