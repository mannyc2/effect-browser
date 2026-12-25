/**
 * Reporting of performance timeline events, as specified in
 * https://w3c.github.io/performance-timeline/#dom-performanceobserver.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command, event } from "../internal/definitions.ts"

/**
 * Previously buffered events would be reported before method returns.
 * See also: timelineEventAdded
 */
export const enable = /*#__PURE__*/ command<[params: Protocol.PerformanceTimeline.EnableRequest], void>(
  "PerformanceTimeline.enable",
  true
)

/** Sent when a performance timeline event is added. See reportPerformanceTimeline method. */
export const timelineEventAdded = /*#__PURE__*/ event<
  "PerformanceTimeline.timelineEventAdded",
  Protocol.PerformanceTimeline.TimelineEventAddedEvent
>("PerformanceTimeline.timelineEventAdded")
