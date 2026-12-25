/** What a tab looks like, once or live. */
import * as Cdp from "@effect-browser/cdp/Cdp"
import * as Page from "@effect-browser/cdp/Page"
import * as Cause from "effect/Cause"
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
import * as Time from "../page/time.ts"
import type { Document } from "./document.ts"
import { type Failure, here } from "./session.ts"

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
  document: Pick<Document, "ask" | "begun">,
  running: Effect.Effect<void>
) => Effect.Effect<Pictures, never, Cdp.Session | Scope.Scope> = /*#__PURE__*/ Effect.fnUntraced(
  function*(document, running) {
    const { ended, send } = yield* here
    /** Chrome never answers for a document that goes away meanwhile, so all of this begins again in the next. */
    const inOne = <A, E>(looks: Effect.Effect<A, E>): Effect.Effect<A, E | Failure> =>
      document.begun.pipe(Effect.andThen(Effect.suspend(() => inOne(looks))), Effect.raceFirst(looks))
    /** The whole window. */
    const taken = (quality: number): Effect.Effect<string, Failure> =>
      send(Page.captureScreenshot({ ...jpeg, quality })).pipe(
        Effect.retry({ while: isBlank, schedule: Schedule.spaced("20 millis"), times: 100 }),
        Effect.map(({ data }) => data)
      )
    /** A part of the window and a picture of it all. Another page has no such element, or has it elsewhere. */
    const found = Effect.fnUntraced(function*(part: Ref | Box | undefined, scale: number) {
      const view = yield* document.ask("view", part)
      if (Predicate.isString(view)) {
        const target = Predicate.isString(part) ? part : `the part at ${part?.x}, ${part?.y}`
        if (view === "gone") return yield* new NotFound({ target, closest: [] })
        return yield* new NotUsable({ target, because: view })
      }
      const isAsShown = part === undefined && scale === view.ratio
      return { box: view.box, isAsShown, whole: yield* taken(isAsShown ? jpeg.quality : 90), shownAt: yield* Time.now }
    })
    const screenshot = Effect.fnUntraced(function*(part: Ref | Box | undefined, scale: number) {
      yield* running
      const { box, isAsShown, shownAt, whole } = yield* inOne(found(part, scale))
      return yield* picture(isAsShown ? whole : yield* document.ask("cut", whole, box, scale), box, shownAt)
    })

    /** The shortest time that a live picture took to get here, by both clocks. Chrome's may be another computer's. */
    let shortest = Infinity
    /** When the last live picture was shown, by Chrome's clock and by ours. */
    let last = { shown: 0, at: 0 }
    const frames = Stream.callback<Screenshot, Failure>(Effect.fnUntraced(function*(queue) {
      yield* running
      // Chrome makes the next picture once this is done with one.
      yield* send(Cdp.answer(
        Page.screencastFrame,
        Effect.fnUntraced(function*({ data, metadata }) {
          const now = yield* Time.millis
          const shown = metadata.timestamp === undefined ? now : metadata.timestamp * 1000
          // Chrome's clock was set back, so what was known of it holds no more.
          if (shown < last.shown) shortest = Infinity
          shortest = Math.min(shortest, now - shown)
          last = { shown, at: Math.max(last.at, shown + shortest) }
          const box = { x: 0, y: 0, width: metadata.deviceWidth, height: metadata.deviceHeight }
          yield* Queue.offer(queue, yield* picture(data, box, DateTime.makeUnsafe(last.at)))
        })
      ))
      yield* send(Page.startScreencast({ ...jpeg, everyNthFrame: 1 }))
    }))
    const shared = yield* frames.pipe(
      Stream.interruptWhen(ended),
      Stream.share({ capacity: 1, strategy: "sliding", replay: 1 })
    )
    // Where the browser's scope closes, sharing stops a moment before the connection ends, with no word of why.
    const screencast = Stream.catchCauseIf(shared, Cause.hasInterruptsOnly, () => Stream.fromEffectDrain(ended))
    return {
      screenshot,
      screencast,
      still: Effect.suspend(() => {
        let live: Uint8Array | undefined
        let changedAt = 0
        const asked = Effect.zip(Time.millis, inOne(taken(jpeg.quality)))
        // A tab that is covered may draw only what it is asked for, so this waits for no live picture.
        const compared = Effect.gen(function*() {
          let before = yield* asked
          for (;;) {
            yield* Effect.sleep("500 millis")
            const after = yield* asked
            // A live picture that comes late may show what went on before.
            if (after[1] === before[1] && changedAt < before[0]) return
            before = after
          }
        })
        return screencast.pipe(
          Stream.runForEach(({ data, shownAt }) =>
            Effect.sync(() => {
              if (live !== undefined && !Equal.equals(live, data)) changedAt = DateTime.toEpochMillis(shownAt)
              live = data
            })
          ),
          Effect.andThen(Effect.never),
          Effect.raceFirst(compared)
        )
      })
    }
  }
)
