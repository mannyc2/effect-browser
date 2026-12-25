/** What a tab looks like, once or live. */
import * as Cdp from "@effect-browser/cdp/Cdp"
import * as Page from "@effect-browser/cdp/Page"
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
import { type Failure, here } from "./session.ts"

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
  running: Effect.Effect<void>
) => Effect.Effect<Pictures, never, Cdp.Session | Scope.Scope> = /*#__PURE__*/ Effect.fnUntraced(function*(running) {
  const { ended, send } = yield* here
  const screenshot = Effect.fnUntraced(function*(part: Box | undefined, scale: number) {
    yield* running
    const { cssVisualViewport: view } = yield* send(Page.getLayoutMetrics())
    const { clientHeight, clientWidth, pageX, pageY } = view
    const box = part ?? { x: 0, y: 0, width: clientWidth, height: clientHeight }
    const isInside = box.x >= 0 && box.y >= 0 && box.x + box.width <= clientWidth && box.y + box.height <= clientHeight
    const clip = { ...box, x: box.x + pageX, y: box.y + pageY, scale }
    const { data } = yield* send(Page.captureScreenshot({
      ...jpeg,
      ...((part !== undefined || scale !== 1) && { clip, captureBeyondViewport: !isInside })
    }))
    return yield* picture(data, box, yield* DateTime.now)
  })

  const frames = Stream.callback<Screenshot, Failure>(Effect.fnUntraced(function*(queue) {
    yield* running
    // Chrome makes the next picture once this is done with one.
    yield* send(Cdp.answer(
      Page.screencastFrame,
      Effect.fnUntraced(function*({ data, metadata }) {
        const { deviceHeight, deviceWidth, timestamp = 0 } = metadata
        const box = { x: 0, y: 0, width: deviceWidth, height: deviceHeight }
        yield* Queue.offer(queue, yield* picture(data, box, DateTime.makeUnsafe(timestamp * 1000)))
      })
    ))
    yield* send(Page.startScreencast({ ...jpeg, everyNthFrame: 1 }))
  }))
  const screencast = yield* frames.pipe(
    Stream.interruptWhen(ended),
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
