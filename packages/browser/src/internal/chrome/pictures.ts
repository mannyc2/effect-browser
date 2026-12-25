/** What a tab looks like, once or live. */
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as Equal from "effect/Equal"
import * as Queue from "effect/Queue"
import type * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import type { Box } from "../page/outlineTypes.ts"
import { Screenshot } from "../page/pageTypes.ts"
import { next } from "../page/streams.ts"
import type { Failure, Session } from "./cdp.ts"

export interface Pictures {
  readonly screenshot: (part: Box | undefined, scale: number) => Effect.Effect<Screenshot, Failure>
  readonly screencast: Stream.Stream<Screenshot, Failure>
  readonly still: Effect.Effect<void, Failure>
}

const jpeg = { format: "jpeg", quality: 80 } as const
const picture = (base64: string, box: Box, shownAt: DateTime.Utc) =>
  Effect.fromResult(Base64.decode(base64)).pipe(
    Effect.orDie,
    Effect.map((data) => new Screenshot({ mediaType: "image/jpeg", data, box, shownAt }))
  )

/** `running` waits until the tab can be pictured. */
export const make: (
  session: Session,
  running: Effect.Effect<void>
) => Effect.Effect<Pictures, never, Scope.Scope> = /*#__PURE__*/ Effect.fnUntraced(function*(session, running) {
  const screenshot = Effect.fnUntraced(function*(part: Box | undefined, scale: number) {
    yield* running
    const { cssVisualViewport: view } = yield* session.send("Page.getLayoutMetrics")
    const { clientHeight, clientWidth, pageX, pageY } = view
    const box = part ?? { x: 0, y: 0, width: clientWidth, height: clientHeight }
    const isInside = box.x >= 0 && box.y >= 0 && box.x + box.width <= clientWidth && box.y + box.height <= clientHeight
    const clip = { ...box, x: box.x + pageX, y: box.y + pageY, scale }
    const { data } = yield* session.send("Page.captureScreenshot", {
      ...jpeg,
      ...((part !== undefined || scale !== 1) && { clip, captureBeyondViewport: !isInside })
    })
    return yield* picture(data, box, yield* DateTime.now)
  })

  const frames = Stream.callback<Screenshot, Failure>(Effect.fnUntraced(function*(queue) {
    yield* running
    yield* session.listen(
      "Page.screencastFrame",
      Effect.fnUntraced(function*({ data, metadata, sessionId }) {
        const { deviceHeight, deviceWidth, timestamp = 0 } = metadata
        const box = { x: 0, y: 0, width: deviceWidth, height: deviceHeight }
        yield* Queue.offer(queue, yield* picture(data, box, DateTime.makeUnsafe(timestamp * 1000)))
        yield* session.tell("Page.screencastFrameAck", { sessionId })
      })
    )
    // While a page is on its way, Chrome answers neither. So one who gives up mustn't wait for them.
    yield* Effect.addFinalizer(() => session.tell("Page.stopScreencast"))
    yield* session.send("Page.startScreencast", { ...jpeg, everyNthFrame: 1 })
  }))
  const screencast = yield* frames.pipe(
    Stream.interruptWhen(session.ended),
    Stream.share({ capacity: 1, strategy: "sliding", replay: 1 })
  )
  return {
    screenshot,
    screencast,
    still: screencast.pipe(
      Stream.changesWith((before, after) => Equal.equals(before.data, after.data)),
      Stream.debounce("500 millis"),
      next,
      Effect.asVoid
    )
  }
})
