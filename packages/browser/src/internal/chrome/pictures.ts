/** What a tab looks like, once or live. */
import * as Clock from "effect/Clock"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as Equal from "effect/Equal"
import * as Predicate from "effect/Predicate"
import * as Queue from "effect/Queue"
import * as Schedule from "effect/Schedule"
import type * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import { NotFound, NotUsable } from "../../PageError.ts"
import type { Box, Ref } from "../page/outlineTypes.ts"
import { Screenshot } from "../page/pageTypes.ts"
import { next } from "../page/streams.ts"
import type { Failure, Session } from "./cdp.ts"
import type { Document } from "./document.ts"

export interface Pictures {
  readonly screenshot: (
    part: Ref | Box | undefined,
    scale: number
  ) => Effect.Effect<Screenshot, Failure | NotFound | NotUsable>
  readonly screencast: Stream.Stream<Screenshot, Failure>
  readonly still: Effect.Effect<void, Failure>
}

const jpeg = { format: "jpeg", quality: 80 } as const
const picture = (base64: string, box: Box, shownAt: DateTime.Utc) =>
  Effect.fromResult(Base64.decode(base64)).pipe(
    Effect.orDie,
    Effect.map((data) => new Screenshot({ mediaType: "image/jpeg", data, box, shownAt }))
  )
/** Chrome's answer while a page has drawn nothing yet. */
const isBlank = (error: Failure): boolean =>
  error._tag === "CommandFailed" && error.message === "Unable to capture screenshot"

/** `running` waits until the tab can be pictured. */
export const make: (
  session: Session,
  document: Pick<Document, "ask" | "begun">,
  running: Effect.Effect<void>
) => Effect.Effect<Pictures, never, Scope.Scope> = /*#__PURE__*/ Effect.fnUntraced(
  function*(session, document, running) {
    /** The whole window. Chrome never answers for a document that goes away meanwhile, so it is asked again in the next. */
    const taken = (quality: number): Effect.Effect<string, Failure> =>
      document.begun(Effect.void).pipe(
        Effect.andThen(Effect.suspend(() => taken(quality))),
        Effect.raceFirst(
          session.send("Page.captureScreenshot", { ...jpeg, quality }).pipe(
            Effect.retry({ while: isBlank, schedule: Schedule.spaced("20 millis"), times: 100 }),
            Effect.map(({ data }) => data)
          )
        )
      )
    const screenshot = Effect.fnUntraced(function*(part: Ref | Box | undefined, scale: number) {
      yield* running
      const view = yield* document.ask("view", part)
      if (Predicate.isString(view)) {
        const target = Predicate.isString(part) ? part : `the part at ${part?.x}, ${part?.y}`
        if (view === "gone") return yield* new NotFound({ target, closest: [] })
        return yield* new NotUsable({ target, because: view })
      }
      const { box, ratio } = view
      const isAsShown = part === undefined && scale === ratio
      const whole = yield* taken(isAsShown ? jpeg.quality : 90)
      const shownAt = yield* DateTime.now
      return yield* picture(isAsShown ? whole : yield* document.ask("cut", whole, box, scale), box, shownAt)
    })

    /** The shortest time that a live picture took to get here, by both clocks. Chrome's may be another computer's. */
    let shortest = Infinity
    const frames = Stream.callback<Screenshot, Failure>(Effect.fnUntraced(function*(queue) {
      yield* running
      yield* session.listen(
        "Page.screencastFrame",
        Effect.fnUntraced(function*({ data, metadata, sessionId }) {
          const now = yield* Clock.currentTimeMillis
          const shown = metadata.timestamp === undefined ? now : metadata.timestamp * 1000
          shortest = Math.min(shortest, now - shown)
          const box = { x: 0, y: 0, width: metadata.deviceWidth, height: metadata.deviceHeight }
          yield* Queue.offer(queue, yield* picture(data, box, DateTime.makeUnsafe(shown + shortest)))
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
  }
)
