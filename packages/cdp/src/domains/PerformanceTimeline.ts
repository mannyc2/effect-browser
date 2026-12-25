/**
 * Reporting of performance timeline events, as specified in
 * https://w3c.github.io/performance-timeline/#dom-performanceobserver.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { event, keptOn } from "../internal/definitions.ts"

/**
 * Previously buffered events would be reported before method returns.
 * See also: timelineEventAdded
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const enable = /*#__PURE__*/ keptOn<[params: Protocol.PerformanceTimeline.EnableRequest], void>(
  "PerformanceTimeline.enable",
  { method: "PerformanceTimeline.enable", params: { eventTypes: [] } },
  true
)

/** Sent when a performance timeline event is added. See reportPerformanceTimeline method. */
export const timelineEventAdded = /*#__PURE__*/ event<
  "PerformanceTimeline.timelineEventAdded",
  Protocol.PerformanceTimeline.TimelineEventAddedEvent
>("PerformanceTimeline.timelineEventAdded")
