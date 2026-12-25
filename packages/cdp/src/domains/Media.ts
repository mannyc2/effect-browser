/**
 * This domain allows detailed inspection of media elements.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command, event, keptOn } from "../internal/definitions.ts"

/**
 * Enables the Media domain
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const enable = /*#__PURE__*/ keptOn<[], void>("Media.enable", { method: "Media.disable", params: {} }, true)

/** Disables the Media domain. */
export const disable = /*#__PURE__*/ command<[], void>("Media.disable", true)

/**
 * This can be called multiple times, and can be used to set / override /
 * remove player properties. A null propValue indicates removal.
 */
export const playerPropertiesChanged = /*#__PURE__*/ event<
  "Media.playerPropertiesChanged",
  Protocol.Media.PlayerPropertiesChangedEvent
>("Media.playerPropertiesChanged")

/**
 * Send events as a list, allowing them to be batched on the browser for less
 * congestion. If batched, events must ALWAYS be in chronological order.
 */
export const playerEventsAdded = /*#__PURE__*/ event<"Media.playerEventsAdded", Protocol.Media.PlayerEventsAddedEvent>(
  "Media.playerEventsAdded"
)

/** Send a list of any messages that need to be delivered. */
export const playerMessagesLogged = /*#__PURE__*/ event<
  "Media.playerMessagesLogged",
  Protocol.Media.PlayerMessagesLoggedEvent
>("Media.playerMessagesLogged")

/** Send a list of any errors that need to be delivered. */
export const playerErrorsRaised = /*#__PURE__*/ event<
  "Media.playerErrorsRaised",
  Protocol.Media.PlayerErrorsRaisedEvent
>("Media.playerErrorsRaised")

/**
 * Called whenever a player is created, or when a new agent joins and receives
 * a list of active players. If an agent is restored, it will receive one
 * event for each active player.
 */
export const playerCreated = /*#__PURE__*/ event<"Media.playerCreated", Protocol.Media.PlayerCreatedEvent>(
  "Media.playerCreated"
)
